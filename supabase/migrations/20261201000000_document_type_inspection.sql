-- Reunión con el Sindicato 24 (2026-12-01): la inspección vehicular pasa a ser un documento más del conductor.
-- Va en una migración aparte a propósito: un valor nuevo de un enum no se puede usar en la misma transacción
-- en que se agrega (ALTER TYPE ... ADD VALUE), y el valor lo usarán las subidas de driver_documents (fase 2), no la migración siguiente.
alter type public.document_type add value if not exists 'inspection';
