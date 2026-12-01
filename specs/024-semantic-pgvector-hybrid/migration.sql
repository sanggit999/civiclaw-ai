-- =============================================================================
-- Spec 024: Nâng cấp Hybrid RRF (pgvector Cosine + Full-Text Search) cho Supabase
-- Tuân thủ supabase-postgres-best-practices: Partial Index + Set-based CTE + SET search_path
-- Lưu ý: Chạy file này 1 lần trong Supabase SQL Editor (Dashboard) nếu muốn dùng RRF phía SQL.
-- Hệ thống Node.js (HybridLegalRetriever) vẫn hoạt động tốt kể cả trước khi chạy file này.
-- =============================================================================

-- 1. Partial index trên các bản ghi chưa có embedding giúp tác vụ kiểm đếm & backfill O(log N)
CREATE INDEX IF NOT EXISTS idx_legal_chunks_missing_embedding
ON public.legal_chunks (id)
WHERE embedding IS NULL;

-- 2. Nâng cấp match_legal_chunks hỗ trợ Hybrid RRF (Semantic Vector + FTS ts_rank)
CREATE OR REPLACE FUNCTION public.match_legal_chunks (
    query_text TEXT DEFAULT '',
    query_embedding VECTOR(768) DEFAULT NULL,
    match_count INT DEFAULT 5,
    filter_domain TEXT DEFAULT NULL
)
RETURNS TABLE (
    id TEXT,
    doc_number TEXT,
    domain TEXT,
    article TEXT,
    clause TEXT,
    point TEXT,
    full_reference TEXT,
    content TEXT,
    keywords TEXT[],
    similarity FLOAT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    rrf_k CONSTANT INT := 60;
    safe_limit CONSTANT INT := LEAST(GREATEST(COALESCE(match_count, 5), 1), 100);
    candidate_limit CONSTANT INT := GREATEST(safe_limit * 3, 20);
    has_text CONSTANT BOOLEAN := (query_text IS NOT NULL AND length(btrim(query_text)) > 0);
BEGIN
    IF query_embedding IS NOT NULL AND has_text THEN
        RETURN QUERY
        WITH vec_candidates AS (
            SELECT
                lc.id,
                (1 - (lc.embedding <=> query_embedding))::FLOAT AS vec_sim,
                ROW_NUMBER() OVER (ORDER BY lc.embedding <=> query_embedding ASC) AS vec_rank
            FROM public.legal_chunks lc
            WHERE lc.embedding IS NOT NULL
              AND (filter_domain IS NULL OR lc.domain = filter_domain)
            ORDER BY lc.embedding <=> query_embedding ASC
            LIMIT candidate_limit
        ),
        fts_candidates AS (
            SELECT
                lc.id,
                ROW_NUMBER() OVER (
                    ORDER BY ts_rank(lc.search_vector, websearch_to_tsquery('simple', query_text)) DESC
                ) AS fts_rank
            FROM public.legal_chunks lc
            WHERE lc.search_vector @@ websearch_to_tsquery('simple', query_text)
              AND (filter_domain IS NULL OR lc.domain = filter_domain)
            ORDER BY ts_rank(lc.search_vector, websearch_to_tsquery('simple', query_text)) DESC
            LIMIT candidate_limit
        ),
        fused AS (
            SELECT
                COALESCE(v.id, f.id) AS cid,
                COALESCE(v.vec_sim, 0)::FLOAT AS pure_vec_sim,
                (
                    COALESCE(1.0 / (rrf_k + v.vec_rank), 0) +
                    COALESCE(1.0 / (rrf_k + f.fts_rank), 0)
                )::FLOAT AS rrf_score
            FROM vec_candidates v
            FULL OUTER JOIN fts_candidates f ON v.id = f.id
        )
        SELECT
            lc.id,
            lc.doc_number,
            lc.domain,
            lc.article,
            lc.clause,
            lc.point,
            lc.full_reference,
            lc.content,
            lc.keywords,
            fused.pure_vec_sim AS similarity
        FROM fused
        JOIN public.legal_chunks lc ON lc.id = fused.cid
        ORDER BY fused.rrf_score DESC, fused.pure_vec_sim DESC
        LIMIT safe_limit;
    ELSE
        RETURN QUERY
        SELECT
            lc.id,
            lc.doc_number,
            lc.domain,
            lc.article,
            lc.clause,
            lc.point,
            lc.full_reference,
            lc.content,
            lc.keywords,
            CASE
                WHEN query_embedding IS NOT NULL AND lc.embedding IS NOT NULL THEN
                    (1 - (lc.embedding <=> query_embedding))::FLOAT
                ELSE
                    ts_rank(lc.search_vector, websearch_to_tsquery('simple', query_text))::FLOAT
            END AS similarity
        FROM public.legal_chunks lc
        WHERE
            (filter_domain IS NULL OR lc.domain = filter_domain)
            AND (
                (query_embedding IS NOT NULL AND lc.embedding IS NOT NULL)
                OR (has_text AND lc.search_vector @@ websearch_to_tsquery('simple', query_text))
            )
        ORDER BY similarity DESC
        LIMIT safe_limit;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.match_legal_chunks TO anon, authenticated, service_role;
