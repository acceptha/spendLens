import asyncio
import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.auth.deps import current_user_id
from app.categories.service import category_exists
from app.categorization.essential import ESSENTIAL_CATEGORIES
from app.categorization.merchant import normalize_merchant
from app.categorization.service import classify as classify_category
from app.categorization.service import learned_categories
from app.dashboard.service import month_range
from app.db import acquire
from app.parsers import ParseError, ParseResult, detect
from app.parsers.xls import is_xls, xls_to_xlsx
from app.transactions.schemas import (
    ApplyToMerchantResponse,
    EssentialPatchRequest,
    ManualTransactionRequest,
    PaymentMethodNameRequest,
    PaymentMethodOut,
    PaymentMethodPatchRequest,
    TransactionOut,
    TransactionPatchRequest,
    TransactionPatchResponse,
    UploadResponse,
)
from app.transactions.service import (
    apply_category_to_merchant,
    insert_manual,
    insert_transactions,
    list_payment_methods,
    remove_transaction,
    same_merchant_pending,
    set_payment_method_name,
    today_kst,
    update_category,
    update_essential,
    update_payment_method,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


_MAX_FILE_BYTES = 10 * 1024 * 1024  # 10MB
_ALLOWED_EXTS = (".xlsx", ".xls")
_CLASSIFY_CONCURRENCY = 8  # 업로드 한 건이 동시에 여는 분류(LLM) 호출 수
_ALLOWED_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


# TransactionOut 한 행을 만드는 SELECT 컬럼 — 목록·직접 입력 응답이 같은 모양이 되도록 공유.
_TXN_COLUMNS = """
    id::text, txn_date, txn_time, amount, merchant_raw, merchant_normalized,
    approval_no, card_last4, installment_months, is_canceled,
    category, source_type,
    category AS auto_category,
    user_category_override,
    effective_category,
    essential_override,
    COALESCE(essential_override, effective_category = ANY({essential_param}::text[]))
      AS effective_essential,
    effective_payment_method AS payment_method,
    payment_method_override
"""

# 고정 상수끼리만 결합(사용자 입력 없음) → S608 오탐.
_LIST_SQL = "SELECT " + _TXN_COLUMNS.format(essential_param="$8") + """
    FROM transactions
    WHERE user_id = $1
      AND ($2::date IS NULL OR (txn_date >= $2 AND txn_date < $3))
      AND ($4::text[] IS NULL OR effective_category = ANY($4))
      AND ($5::text IS NULL OR merchant_raw ILIKE '%' || $5 || '%')
      AND ($9::text IS NULL OR effective_payment_method = $9)
    ORDER BY txn_date DESC, txn_time DESC NULLS LAST, created_at DESC, id
    LIMIT $6 OFFSET $7
"""  # noqa: S608


def _escape_like(s: str) -> str:
    r"""LIKE 와일드카드(%, _)를 글자 그대로 찾도록 이스케이프(기본 이스케이프 문자 \)."""
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _parse_statement(file_bytes: bytes) -> tuple[str, ParseResult]:
    """동기 CPU 작업(압축 해제·셀 순회) — 이벤트 루프를 막지 않게 스레드에서 돌린다."""
    if is_xls(file_bytes):
        # 레거시 .xls는 메모리에서 .xlsx로 변환해 기존 파서를 그대로 쓴다.
        file_bytes = xls_to_xlsx(file_bytes)
    source_type, parser = detect(file_bytes)
    return source_type, parser(file_bytes)


_ONE_SQL = (
    "SELECT " + _TXN_COLUMNS.format(essential_param="$2")  # noqa: S608
    + " FROM transactions WHERE id = $1"
)


@router.post("/upload", response_model=UploadResponse)
async def upload(
    file: UploadFile = File(...),  # noqa: B008
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> UploadResponse:
    if not file.filename or not file.filename.lower().endswith(_ALLOWED_EXTS):
        raise HTTPException(
            status_code=400,
            detail={"error": "INVALID_FILE_TYPE", "expected": ", ".join(_ALLOWED_EXTS)},
        )
    if file.content_type and file.content_type != _ALLOWED_MIME:
        # MIME 미스매치는 경고만 (브라우저별 다름) — 확장자 통과면 진행
        pass

    # 한도+1바이트까지만 읽는다 — 큰 파일을 통째로 메모리에 올린 뒤 거절하지 않게.
    file_bytes = await file.read(_MAX_FILE_BYTES + 1)
    if len(file_bytes) > _MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail={"error": "FILE_TOO_LARGE"})

    try:
        source_type, result = await asyncio.to_thread(_parse_statement, file_bytes)
    except ParseError as e:
        raise HTTPException(status_code=400, detail={"error": e.code, **e.details}) from e

    async with acquire() as conn:
        learned = await learned_categories(conn, user_id)
    # 분류(Redis·LLM 왕복)는 가맹점당 한 번만, 그리고 동시에 — LLM 호출은 건당 0.5~1초라
    # 순차로 돌리면 처음 보는 가맹점이 많은 명세서에서 수십 초가 걸린다.
    pending = list(dict.fromkeys(
        tx.merchant_raw for tx in result.transactions
        if normalize_merchant(tx.merchant_raw) not in learned
    ))
    limiter = asyncio.Semaphore(_CLASSIFY_CONCURRENCY)

    async def _classify(merchant: str) -> str:
        async with limiter:
            return await classify_category(merchant)

    classified = dict(zip(
        pending, await asyncio.gather(*(_classify(m) for m in pending)), strict=True
    ))
    for tx in result.transactions:
        tx.category = (
            learned.get(normalize_merchant(tx.merchant_raw)) or classified[tx.merchant_raw]
        )

    source_file_id = uuid4()
    # 한 트랜잭션 — 중간에 실패하면 업로드 기록과 거래가 함께 롤백된다.
    async with acquire() as conn, conn.transaction():
        await conn.execute(
            """
            INSERT INTO source_files
              (id, user_id, source_type, filename, rows_total, rows_inserted, rows_skipped)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            """,
            source_file_id, user_id, source_type, file.filename,
            result.rows_total, 0, 0,
        )
        inserted, skipped = await insert_transactions(
            conn, user_id, source_file_id, source_type, result.transactions
        )
        await conn.execute(
            """
            UPDATE source_files SET rows_inserted = $1, rows_skipped = $2 WHERE id = $3
            """,
            inserted, skipped, source_file_id,
        )

    return UploadResponse(uploaded=inserted, skipped=skipped, parse_errors=result.parse_errors)


@router.get("/months", response_model=list[str], summary="사용자별 거래가 있는 월 목록 (DESC)")
async def list_months(
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[str]:
    async with acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT DISTINCT to_char(txn_date, 'YYYY-MM') AS month
            FROM transactions
            WHERE user_id = $1
            ORDER BY month DESC
            """,
            user_id,
        )
    return [r["month"] for r in rows]


@router.get("", response_model=list[TransactionOut], summary="거래 목록 (필터/검색/페이지네이션)")
async def list_transactions(
    month: str | None = None,
    date: datetime.date | None = None,
    category: str | None = None,
    search: str | None = None,
    payment_method: str | None = None,
    limit: int = 50,
    offset: int = 0,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[TransactionOut]:
    month_from = month_to = None
    if month is not None:
        try:
            month_from, month_to = month_range(month)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    if date is not None:
        # 하루만 — 달력에서 날짜를 눌렀을 때. month와 같이 오면 date가 우선한다.
        month_from, month_to = date, date + datetime.timedelta(days=1)
    if not (1 <= limit <= 200):
        raise HTTPException(status_code=400, detail="INVALID_LIMIT")
    if offset < 0:
        raise HTTPException(status_code=400, detail="INVALID_LIMIT")

    categories_list = (
        [c.strip() for c in category.split(",") if c.strip()] if category else None
    )
    # 모든 토큰이 빈 문자열(`category=,,,`)이면 []가 되어 ANY('{}')가 0 행을 반환
    # → 의도(필터 없음)와 어긋나므로 None으로 치환
    categories = categories_list if categories_list else None

    async with acquire() as conn:
        rows = await conn.fetch(
            _LIST_SQL,
            user_id, month_from, month_to, categories,
            _escape_like(search) if search else None, limit, offset,
            list(ESSENTIAL_CATEGORIES), payment_method or None,
        )
    return [TransactionOut(**dict(r)) for r in rows]


@router.get("/payment-methods", response_model=list[PaymentMethodOut],
            summary="사용자의 거래에 쓰인 결제수단과 이름")
async def get_payment_methods(
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[PaymentMethodOut]:
    async with acquire() as conn:
        rows = await list_payment_methods(conn, user_id)
    return [PaymentMethodOut(**r) for r in rows]


@router.put("/payment-methods/name", status_code=204, summary="결제수단(카드)에 이름 붙이기")
async def put_payment_method_name(
    req: PaymentMethodNameRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        await set_payment_method_name(conn, user_id, req.method, req.name)


@router.patch("/{transaction_id}/payment-method", status_code=204)
async def patch_transaction_payment_method(
    transaction_id: UUID,
    req: PaymentMethodPatchRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        updated = await update_payment_method(
            conn, user_id, transaction_id, req.payment_method
        )
    if not updated:
        raise HTTPException(status_code=404, detail="NOT_FOUND")


@router.patch("/{transaction_id}", response_model=TransactionPatchResponse)
async def patch_transaction(
    transaction_id: UUID,
    req: TransactionPatchRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> TransactionPatchResponse:
    async with acquire() as conn:
        if not await category_exists(conn, user_id, req.category):
            raise HTTPException(status_code=400, detail="INVALID_CATEGORY")
        updated = await update_category(conn, user_id, transaction_id, req.category)
        if not updated:
            raise HTTPException(status_code=404, detail="NOT_FOUND")
        pending, merchant = await same_merchant_pending(conn, user_id, transaction_id)
    return TransactionPatchResponse(same_merchant_pending=pending, merchant=merchant)


@router.post("/{transaction_id}/apply-to-merchant", response_model=ApplyToMerchantResponse)
async def apply_to_merchant(
    transaction_id: UUID,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> ApplyToMerchantResponse:
    async with acquire() as conn:
        updated = await apply_category_to_merchant(conn, user_id, transaction_id)
    if updated is None:
        raise HTTPException(status_code=404, detail="NOT_FOUND")
    return ApplyToMerchantResponse(updated=updated)


@router.patch("/{transaction_id}/essential", status_code=204)
async def patch_transaction_essential(
    transaction_id: UUID,
    req: EssentialPatchRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        updated = await update_essential(
            conn, user_id, transaction_id, req.essential_override
        )
    if not updated:
        raise HTTPException(status_code=404, detail="NOT_FOUND")


@router.delete("/{transaction_id}", status_code=204)
async def delete_transaction(
    transaction_id: UUID,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        deleted = await remove_transaction(conn, user_id, transaction_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="NOT_FOUND")


@router.post("", response_model=TransactionOut, status_code=201)
async def create_transaction(
    req: ManualTransactionRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> TransactionOut:
    if req.txn_date > today_kst():
        raise HTTPException(status_code=400, detail="FUTURE_DATE")

    category: str
    if req.category is not None:
        async with acquire() as conn:
            if not await category_exists(conn, user_id, req.category):
                raise HTTPException(status_code=400, detail="INVALID_CATEGORY")
        category = req.category
    elif req.kind == "income":
        category = "income"
    else:
        async with acquire() as conn:
            learned = await learned_categories(conn, user_id)
        category = learned.get(normalize_merchant(req.merchant)) or await classify_category(
            req.merchant
        )

    # 기존 규칙: 지출(출금)은 양수, 수입(입금)은 음수
    amount = Decimal(req.amount if req.kind == "expense" else -req.amount)
    async with acquire() as conn:
        txn_id = await insert_manual(
            conn, user_id, txn_date=req.txn_date, amount=amount,
            merchant=req.merchant, category=category,
            payment_method=req.payment_method,
        )
        row = await conn.fetchrow(_ONE_SQL, txn_id, list(ESSENTIAL_CATEGORIES))
    return TransactionOut(**dict(row))
