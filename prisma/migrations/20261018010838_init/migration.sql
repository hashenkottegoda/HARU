-- Baseline migration (M0). It creates no tables: it exists so every
-- environment starts with a migration history and `prisma migrate` is
-- exercised from day one. Tables are added from M1 onwards.
SELECT 1;
