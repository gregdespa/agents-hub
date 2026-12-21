// Schéma du knowledge graph (Neo4j 5 Community). Appliqué par `uv run python -m kg.cli schema`.
// La dimension des index vectoriels ($dim) vaut EMBED_DIM (1024 pour bge-m3).

CREATE CONSTRAINT entity_key IF NOT EXISTS FOR (e:Entity) REQUIRE e.key IS UNIQUE;
CREATE CONSTRAINT episode_id IF NOT EXISTS FOR (e:Episode) REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT episode_hash IF NOT EXISTS FOR (e:Episode) REQUIRE e.hash IS UNIQUE;
CREATE CONSTRAINT summary_scope IF NOT EXISTS FOR (s:Summary) REQUIRE s.scope IS UNIQUE;
CREATE CONSTRAINT page_slug IF NOT EXISTS FOR (p:Page) REQUIRE p.slug IS UNIQUE;

CREATE INDEX entity_alias_keys IF NOT EXISTS FOR (e:Entity) ON (e.alias_keys);
CREATE INDEX episode_processed IF NOT EXISTS FOR (e:Episode) ON (e.processed, e.date);
CREATE INDEX rel_id IF NOT EXISTS FOR ()-[r:REL]-() ON (r.id);
CREATE INDEX pagechunk_page IF NOT EXISTS FOR (c:PageChunk) ON (c.page);
CREATE INDEX writelog_batch IF NOT EXISTS FOR (w:WriteLog) ON (w.batch);

CREATE VECTOR INDEX entity_embedding IF NOT EXISTS FOR (e:Entity) ON e.embedding
OPTIONS {indexConfig: {`vector.dimensions`: $dim, `vector.similarity_function`: 'cosine'}};
CREATE VECTOR INDEX episode_embedding IF NOT EXISTS FOR (e:Episode) ON e.embedding
OPTIONS {indexConfig: {`vector.dimensions`: $dim, `vector.similarity_function`: 'cosine'}};
CREATE VECTOR INDEX summary_embedding IF NOT EXISTS FOR (s:Summary) ON s.embedding
OPTIONS {indexConfig: {`vector.dimensions`: $dim, `vector.similarity_function`: 'cosine'}};
CREATE VECTOR INDEX pagechunk_embedding IF NOT EXISTS FOR (c:PageChunk) ON c.embedding
OPTIONS {indexConfig: {`vector.dimensions`: $dim, `vector.similarity_function`: 'cosine'}};
