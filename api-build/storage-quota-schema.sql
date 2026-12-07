-- Apply before deploying the quota-enabled API.
CREATE TABLE IF NOT EXISTS receipt_upload_reservations (
 household_id TEXT NOT NULL,
 id TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes >= 0 AND bytes <= 10000000),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(household_id,id)
);
CREATE INDEX IF NOT EXISTS idx_upload_reservation_household ON receipt_upload_reservations(household_id);
