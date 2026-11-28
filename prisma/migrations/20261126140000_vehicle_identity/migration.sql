-- Vehicle identifiers are case-insensitive serial identities. Keep this
-- constraint in the database as well as normalizing values in the service.
DROP INDEX issued_vehicle_chassis;
DROP INDEX issued_vehicle_engine;
CREATE UNIQUE INDEX issued_vehicle_chassis ON "Document" (upper(btrim(chassis))) WHERE kind = 'FORM22' AND status = 'ISSUED' AND chassis IS NOT NULL;
CREATE UNIQUE INDEX issued_vehicle_engine ON "Document" (upper(btrim(engine))) WHERE kind = 'FORM22' AND status = 'ISSUED' AND engine IS NOT NULL;
