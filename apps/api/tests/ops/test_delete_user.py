from app.ops.delete_user import delete_user


async def _seed(conn) -> None:
    uid = await conn.fetchval(
        "INSERT INTO users (email, password_hash) VALUES ('_ops@example.com', 'x') RETURNING id"
    )
    await conn.execute(
        "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
        "category, dedup_hash, raw_row) "
        "VALUES ($1,'test','2026-04-01',1000,'M','shopping','h1','{}'::jsonb)",
        uid,
    )


async def test_delete_user_dry_run_deletes_nothing(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        counts = await delete_user(conn, "_ops@example.com", confirm=False)
        assert counts is not None and counts["transactions"] == 1
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 1


async def test_delete_user_confirm_cascades(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        counts = await delete_user(conn, "_OPS@example.com", confirm=True)  # 이메일은 CITEXT
        assert counts is not None and counts["transactions"] == 1
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 0
        assert await conn.fetchval("SELECT COUNT(*) FROM transactions") == 0


async def test_delete_user_unknown_email_returns_none(test_db_pool):
    async with test_db_pool.acquire() as conn:
        assert await delete_user(conn, "nobody@example.com", confirm=True) is None
