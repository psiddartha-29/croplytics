-- Run this ONLY if you already created the tables with my earlier schema.
USE croplytics;
ALTER TABLE predictions ADD COLUMN actual_production_kg DOUBLE NULL AFTER production_kg;
ALTER TABLE facility_crop_capacity RENAME COLUMN id TO capacity_id;
