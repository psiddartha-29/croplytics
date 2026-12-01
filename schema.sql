CREATE DATABASE IF NOT EXISTS croplytics CHARACTER SET utf8mb4;
USE croplytics;

CREATE TABLE states (
  state_id    INT AUTO_INCREMENT PRIMARY KEY,
  state_name  VARCHAR(100) NOT NULL UNIQUE
);
CREATE TABLE districts (
  district_id   INT AUTO_INCREMENT PRIMARY KEY,
  state_id      INT NOT NULL,
  district_name VARCHAR(100) NOT NULL,
  FOREIGN KEY (state_id) REFERENCES states(state_id)
);
CREATE TABLE mandals (
  mandal_id    INT AUTO_INCREMENT PRIMARY KEY,
  district_id  INT NOT NULL,
  mandal_name  VARCHAR(100) NOT NULL,
  FOREIGN KEY (district_id) REFERENCES districts(district_id)
);
CREATE TABLE crops (
  crop_id       INT AUTO_INCREMENT PRIMARY KEY,
  crop_name     VARCHAR(100) NOT NULL,
  ml_crop_name  VARCHAR(100) NOT NULL
);
CREATE TABLE predictions (
  prediction_id         INT AUTO_INCREMENT PRIMARY KEY,
  prediction_type       ENUM('fertilizer','pesticide','yield','combined') NOT NULL,
  crop_id               INT NOT NULL,
  state_id              INT NOT NULL,
  district_id           INT NULL,
  mandal_id             INT NULL,
  season                VARCHAR(30),
  crop_year             INT,
  area_acres            DOUBLE,
  annual_rainfall_mm    DOUBLE,
  fertilizer_kg         DOUBLE NULL,
  pesticide_kg          DOUBLE NULL,
  yield_kg_per_acre     DOUBLE NULL,
  production_kg         DOUBLE NULL,
  actual_production_kg  DOUBLE NULL,
  created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (crop_id)     REFERENCES crops(crop_id),
  FOREIGN KEY (state_id)    REFERENCES states(state_id),
  FOREIGN KEY (district_id) REFERENCES districts(district_id),
  FOREIGN KEY (mandal_id)   REFERENCES mandals(mandal_id)
);
CREATE TABLE resource_facilities (
  facility_id           INT AUTO_INCREMENT PRIMARY KEY,
  facility_name         VARCHAR(150) NOT NULL,
  facility_type         ENUM('warehouse','cold_storage') NOT NULL,
  state_id              INT NOT NULL,
  district_id           INT NOT NULL,
  mandal_id             INT NOT NULL,
  address               VARCHAR(255),
  total_capacity_tonnes DOUBLE NOT NULL,
  contact_number        VARCHAR(30),
  status                ENUM('active','inactive') DEFAULT 'active',
  created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (state_id)    REFERENCES states(state_id),
  FOREIGN KEY (district_id) REFERENCES districts(district_id),
  FOREIGN KEY (mandal_id)   REFERENCES mandals(mandal_id)
);
CREATE TABLE facility_crop_capacity (
  capacity_id      INT AUTO_INCREMENT PRIMARY KEY,
  facility_id      INT NOT NULL,
  crop_id          INT NOT NULL,
  allocated_tonnes DOUBLE NOT NULL DEFAULT 0,
  occupied_tonnes  DOUBLE NOT NULL DEFAULT 0,
  reserved_tonnes  DOUBLE NOT NULL DEFAULT 0,
  UNIQUE (facility_id, crop_id),
  FOREIGN KEY (facility_id) REFERENCES resource_facilities(facility_id) ON DELETE CASCADE,
  FOREIGN KEY (crop_id)     REFERENCES crops(crop_id)
);
