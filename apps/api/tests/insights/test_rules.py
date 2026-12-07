from app.insights.rules import build_insight


def _aggs(**over):
    base = {
        "month": "2026-04",
        "summary": {
            "total_amount": 128500,
            "transaction_count": 7,
            "prev_month_total": 100000,
            "prev_month_diff_pct": 28.5,
            "income_total": 0,
            "net_savings": -128500,
            "savings_rate": None,
        },
        "by_category": [
            {"category": "housing", "amount": 59800, "count": 1},        # 고정비
            {"category": "entertainment", "amount": 24000, "count": 1},  # 변동비
            {"category": "snack", "amount": 15000, "count": 2},          # 변동비
        ],
        "top_merchants": [
            {"merchant_raw": "이마트 잠실점", "amount": 59800, "count": 1},
        ],
        "by_cost_type": [
            {"cost_type": "fixed", "amount": 59800, "count": 1, "categories": [
                {"category": "housing", "amount": 59800, "count": 1}]},
            {"cost_type": "variable", "amount": 39000, "count": 3, "categories": [
                {"category": "entertainment", "amount": 24000, "count": 1},
                {"category": "snack", "amount": 15000, "count": 2}]},
        ],
    }
    base.update(over)
    return base


def test_build_insight_shape_and_allowed_types():
    out = build_insight(_aggs())
    assert isinstance(out["summary"], str) and out["summary"]
    assert 1 <= len(out["highlights"]) <= 3
    for h in out["highlights"]:
        assert h["type"] in {"top_growth", "anomaly", "saving_tip"}
        assert h["title"] and h["detail"]


def test_top_growth_is_largest_category():
    out = build_insight(_aggs())
    tg = next(h for h in out["highlights"] if h["type"] == "top_growth")
    assert "주거" in tg["title"]


def test_saving_tip_is_largest_variable_category():
    # housing(최대)은 고정비 → saving_tip은 변동비 중 최대인 entertainment여야 함
    out = build_insight(_aggs())
    st = next(h for h in out["highlights"] if h["type"] == "saving_tip")
    assert "여가" in st["title"]


def test_anomaly_is_top_merchant():
    out = build_insight(_aggs())
    an = next(h for h in out["highlights"] if h["type"] == "anomaly")
    assert "이마트 잠실점" in an["title"]


def test_summary_includes_total_and_diff():
    out = build_insight(_aggs())
    assert "128,500" in out["summary"]
    assert "28" in out["summary"]  # 전월 대비 %


def test_empty_month_yields_no_highlights():
    out = build_insight(
        _aggs(summary={"total_amount": 0}, by_category=[], top_merchants=[], by_cost_type=[])
    )
    assert out["highlights"] == []
    assert "없습니다" in out["summary"]


def test_unknown_category_label_is_korean():
    out = build_insight(_aggs(by_category=[{"category": "unknown", "amount": 8000, "count": 1}]))
    titles = " ".join(h["title"] for h in out["highlights"])
    assert "미분류" in titles
    assert "unknown" not in titles


def test_negative_amount_formats_sign_before_won():
    out = build_insight(_aggs())
    assert "순저축 -₩128,500" in out["summary"]
