import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  UploadDropzone, UploadProgress, UploadTarget,
} from "../components/UploadDropzone";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Toast } from "../components/ui/Toast";
import { TransactionList } from "../components/TransactionList";
import { FilterBar } from "../components/FilterBar";
import { ManualEntryForm } from "../components/ManualEntryForm";
import { CategoryManager } from "../components/CategoryManager";
import { ConnectionsDialog } from "../components/ConnectionsDialog";
import { SameMerchantBanner, type SameMerchantOffer } from "../components/SameMerchantBanner";
import type { CostType } from "../lib/categories";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { paymentLabel, paymentOptions } from "../lib/paymentMethods";
import { uploadErrorMessage, uploadSuccessMessage } from "../lib/uploadMessages";
import {
  connectionRequestError, finishedMessage, NOTHING_TO_SYNC_TEXT,
} from "../lib/connectionMessages";
import {
  TXN_PAGE_SIZE,
  useTransactions,
  useUploadStatement,
  useCategoryOverride,
  useDeleteTransaction,
  useApplyToMerchant,
  usePaymentMethods,
  usePaymentMethodOverride,
  useCustomCategories,
  useBuiltinCategories,
  useCreateCategory,
  useConnections,
  useStartSync,
} from "../lib/queries";

export function AppPage() {
  const [searchParams] = useSearchParams();
  const categoryParam = searchParams.get("category");
  const [month, setMonth] = useState<string | null>(null);
  const [categories, setCategories] = useState<string[]>(() =>
    categoryParam ? categoryParam.split(",") : [],
  );
  const [search, setSearch] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, 300);
  // 한 번에 TXN_PAGE_SIZE건씩 — "더 보기"가 이 값을 늘린다.
  const [limit, setLimit] = useState(TXN_PAGE_SIZE);

  // 필터가 바뀌면 다시 첫 페이지부터.
  useEffect(() => {
    setLimit(TXN_PAGE_SIZE);
  }, [month, categories, debouncedSearch, paymentMethod]);

  // 대시보드 차트에서 넘어온 ?category= 를 필터에 반영(이미 마운트돼 있어도).
  useEffect(() => {
    if (categoryParam) setCategories(categoryParam.split(","));
  }, [categoryParam]);

  const txnsQuery = useTransactions({
    month: month ?? undefined,
    category: categories.length ? categories : undefined,
    search: debouncedSearch || undefined,
    paymentMethod: paymentMethod ?? undefined,
    limit,
  });
  const upload = useUploadStatement();
  const categoryOverride = useCategoryOverride();
  const createCategory = useCreateCategory();
  const deleteTxn = useDeleteTransaction();
  const applyToMerchant = useApplyToMerchant();
  const paymentOverride = usePaymentMethodOverride();
  const paymentMethodsQ = usePaymentMethods();
  const customCategories = useCustomCategories();
  const { hidden: hiddenCategories } = useBuiltinCategories();
  // 결제수단: 이름 맵, 칩에서 고를 수 있는 값, 필터에 보일 값(실제로 쓰인 것만).
  const payment = useMemo(() => {
    const rows = paymentMethodsQ.data ?? [];
    const names = Object.fromEntries(rows.flatMap((m) => (m.name ? [[m.method, m.name]] : [])));
    return {
      names,
      options: paymentOptions(rows.map((m) => m.method)),
      filterOptions: rows.map((m) => ({ value: m.method, label: paymentLabel(m.method, names) })),
    };
  }, [paymentMethodsQ.data]);
  const [offer, setOffer] = useState<SameMerchantOffer | null>(null);
  const [managingCategories, setManagingCategories] = useState(false);
  const [addingManual, setAddingManual] = useState(false);
  // 작업 결과 알림(업로드 완료·실패, 일괄 변경) — 하단에 잠깐 떴다 사라진다.
  const [toast, setToast] = useState<{ tone: "positive" | "negative"; text: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  // 카드사 연결(서버에 조회 업체 키가 있을 때만 보인다). 연결·가져오기가 끝나면 결과를 알린다.
  const [managingConnections, setManagingConnections] = useState(false);
  const cards = useConnections((finished) => setToast(finishedMessage(finished)));
  const startSync = useStartSync();

  function uploadFile(file: File) {
    setToast(null);
    setUploadingName(file.name);
    upload.mutate(file, {
      onSuccess: (res) => setToast({ tone: "positive", text: uploadSuccessMessage(res) }),
      onError: (err) => setToast({ tone: "negative", text: uploadErrorMessage(err) }),
    });
  }

  function changeCategory(id: string, category: string) {
    categoryOverride.mutate({ id, category }, {
      onSuccess: (res) => {
        setOffer(res && res.same_merchant_pending > 0 && res.merchant
          ? { id, merchant: res.merchant, category, count: res.same_merchant_pending }
          : null);
      },
    });
  }

  /** 칩에서 새 카테고리를 만들고 그 거래에 바로 지정. 만들기가 실패하면 칩이 이유를 보여준다. */
  async function createAndAssignCategory(id: string, name: string, costType: CostType) {
    const created = await createCategory.mutateAsync({ name, costType });
    changeCategory(id, created.key);
  }

  function applyOffer() {
    if (!offer) return;
    applyToMerchant.mutate(offer.id, {
      onSuccess: (res) => {
        setOffer(null);
        setToast({ tone: "positive", text: `${res.updated}건 변경됨` });
      },
    });
  }

  const txns = txnsQuery.data ?? [];
  // 요청한 만큼 꽉 차서 왔으면 뒤에 더 있을 수 있다.
  const hasMore = !txnsQuery.isPlaceholderData && txns.length >= limit;
  const hasFilter =
    month !== null || categories.length > 0 || debouncedSearch !== "" || paymentMethod !== null;

  return (
    <div className="min-h-screen">
      {/* 제목 줄: 왼쪽 제목, 오른쪽 업로드 버튼. 진행 표시는 아래 한 줄을 다 쓴다(order-last w-full). */}
      <div className="max-w-4xl mx-auto px-4 sm:px-8 pt-4 sm:pt-8 pb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="text-2xl font-bold text-label-strong mr-auto">거래내역</h2>
        {upload.isPending && (
          <UploadProgress
            className="order-last w-full"
            progress={upload.progress}
            fileName={uploadingName}
          />
        )}
        {cards.enabled && (
          <Button variant="outline" type="button" onClick={() => setManagingConnections(true)}>
            카드 연결
          </Button>
        )}
        {cards.connected && (
          <Button
            variant="outline"
            type="button"
            loading={cards.busy || startSync.isPending}
            onClick={() => {
              setToast(null);
              startSync.mutate(undefined, {
                // 화면을 띄워 둔 사이 연결 유지 시간이 지났으면 시작된 카드사가 없다.
                onSuccess: ({ started }) => {
                  if (started.length === 0) setToast({ tone: "negative", text: NOTHING_TO_SYNC_TEXT });
                },
                onError: (err) => setToast({ tone: "negative", text: connectionRequestError(err) }),
              });
            }}
          >
            {cards.busy ? "가져오는 중…" : "지금 가져오기"}
          </Button>
        )}
        <UploadTarget onFile={uploadFile} uploading={upload.isPending} />
      </div>
      <FilterBar
        month={month}
        setMonth={setMonth}
        categories={categories}
        setCategories={setCategories}
        search={search}
        setSearch={setSearch}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        paymentOptions={payment.filterOptions}
        customCategories={customCategories.list}
        hiddenCategories={hiddenCategories}
        onManageCategories={() => setManagingCategories(true)}
        leading={
          <Button
            variant="outline"
            type="button"
            aria-expanded={addingManual}
            onClick={() => setAddingManual((v) => !v)}
          >
            + 직접 입력
          </Button>
        }
      />
      <div className="max-w-4xl mx-auto p-4 sm:p-8">
        <ManualEntryForm open={addingManual} onClose={() => setAddingManual(false)} />
        <CategoryManager open={managingCategories} onClose={() => setManagingCategories(false)} />
        <ConnectionsDialog
          open={managingConnections}
          onClose={() => setManagingConnections(false)}
          connections={cards.connections}
        />
        {txnsQuery.isError && (
          <Alert className="mb-4">거래를 불러오는 중 오류가 발생했습니다.</Alert>
        )}
        {offer && (
          <SameMerchantBanner
            offer={offer}
            pending={applyToMerchant.isPending}
            onApply={applyOffer}
            onDismiss={() => setOffer(null)}
            categoryNames={customCategories.names}
          />
        )}
        {txnsQuery.isPending ? (
          <p className="text-label-alt text-sm">로딩…</p>
        ) : txns.length === 0 && !txnsQuery.isError && !txnsQuery.isPlaceholderData ? (
          hasFilter ? (
            <p className="text-label-alt text-sm">조건에 맞는 거래가 없습니다.</p>
          ) : (
            // 처음 쓰는 화면 — 목록 자리에 큰 업로드 상자.
            <UploadDropzone onFile={uploadFile} uploading={upload.isPending} />
          )
        ) : (
          <div className={txnsQuery.isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <TransactionList
              items={txns}
              truncated={hasMore}
              customCategories={customCategories.list}
              hiddenCategories={hiddenCategories}
              onCategoryChange={changeCategory}
              onCategoryCreate={createAndAssignCategory}
              onDelete={(id) => deleteTxn.mutate(id)}
              payment={{
                options: payment.options,
                names: payment.names,
                onChange: (id, method) => paymentOverride.mutate({ id, method }),
              }}
            />
          </div>
        )}
        {!txnsQuery.isPending && txns.length > 0 && (
          <div className="mt-4 flex items-center justify-between text-sm text-label-alt">
            <span>{`${txns.length.toLocaleString()}건 표시 중`}</span>
            {(hasMore || txnsQuery.isPlaceholderData) && (
              <Button
                variant="text"
                loading={txnsQuery.isFetching}
                onClick={() => setLimit((n) => n + TXN_PAGE_SIZE)}
              >
                {txnsQuery.isFetching ? "불러오는 중…" : "더 보기"}
              </Button>
            )}
          </div>
        )}
      </div>
      {toast && <Toast tone={toast.tone} onClose={closeToast}>{toast.text}</Toast>}
    </div>
  );
}
