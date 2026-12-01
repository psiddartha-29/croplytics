require("dotenv").config();

const express = require("express");
const path = require("path");
const pool = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

const ML_API_URL = process.env.ML_API_URL || "http://127.0.0.1:8000";

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// =====================================
// ML API CONNECTION
// =====================================

async function callMlApi(endpoint, data) {
    const response = await fetch(ML_API_URL + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });

    if (!response.ok) {
        throw new Error(
            "ML API returned error " + response.status + " for " + endpoint
        );
    }

    return await response.json();
}

// =====================================
// COMMON VALIDATION
// =====================================

function commonFieldsAreMissing(body) {
    return !body.crop || !body.season || !body.state || !body.year ||
        !body.area || body.rainfall === undefined ||
        body.rainfall === null;
}

function orNull(value) {
    return value === undefined ? null : value;
}

// =====================================
// ML PREDICTION FUNCTIONS
// =====================================

async function getFertilizer(body) {
    const answer = await callMlApi("/predict/fertilizer", {
        crop: body.crop,
        crop_year: body.year,
        season: body.season,
        state: body.state,
        area_acres: body.area,
        annual_rainfall: body.rainfall
    });

    return answer.predicted_fertilizer_quantity;
}

async function getPesticide(body) {
    const answer = await callMlApi("/predict/pesticide", {
        crop: body.crop,
        crop_year: body.year,
        season: body.season,
        state: body.state,
        area_acres: body.area,
        annual_rainfall_mm: body.rainfall
    });

    return answer.predicted_pesticide_quantity;
}

async function getYield(body, fertilizerKg, pesticideKg) {
    const answer = await callMlApi("/predict", {
        crop: body.crop,
        crop_year: body.year,
        season: body.season,
        state: body.state,
        area_acres: body.area,
        annual_rainfall_mm: body.rainfall,
        fertilizer_kg: fertilizerKg,
        pesticide_kg: pesticideKg
    });

    return answer.predicted_yield_kg_per_acre;
}

// =====================================
// SAVE PREDICTION IN MYSQL
// =====================================

async function savePrediction(body, type, results) {
    try {
        const [cropResult] = await pool.query(
            "SELECT crop_id FROM crops WHERE ml_crop_name = ?",
            [body.crop]
        );

        const [stateResult] = await pool.query(
            "SELECT state_id FROM states WHERE state_name = ?",
            [body.state]
        );

        if (
            cropResult.length === 0 ||
            stateResult.length === 0
        ) {
            throw new Error("Crop or state was not found in the database.");
        }

        const stateId = stateResult[0].state_id;

        const districtId = body.district_id
            ? Number(body.district_id)
            : null;

        const mandalId = body.mandal_id
            ? Number(body.mandal_id)
            : null;

        if (districtId !== null) {
            if (!Number.isInteger(districtId) || districtId <= 0) {
                throw new Error("Invalid district ID.");
            }

            const [districtResult] = await pool.query(
                `SELECT district_id
                 FROM districts
                 WHERE district_id = ? AND state_id = ?`,
                [districtId, stateId]
            );

            if (districtResult.length === 0) {
                throw new Error(
                    "Selected district does not belong to the selected state."
                );
            }
        }

        if (mandalId !== null) {
            if (!Number.isInteger(mandalId) || mandalId <= 0) {
                throw new Error("Invalid mandal ID.");
            }

            if (districtId === null) {
                throw new Error(
                    "Select a district before selecting a mandal."
                );
            }

            const [mandalResult] = await pool.query(
                `SELECT mandal_id
                 FROM mandals
                 WHERE mandal_id = ? AND district_id = ?`,
                [mandalId, districtId]
            );

            if (mandalResult.length === 0) {
                throw new Error(
                    "Selected mandal does not belong to the selected district."
                );
            }
        }

        await pool.query(
            `INSERT INTO predictions
                (
                    prediction_type,
                    crop_id,
                    state_id,
                    district_id,
                    mandal_id,
                    season,
                    crop_year,
                    area_acres,
                    annual_rainfall_mm,
                    fertilizer_kg,
                    pesticide_kg,
                    yield_kg_per_acre,
                    production_kg
                )
             VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?
             )`,
            [
                type,
                cropResult[0].crop_id,
                stateId,
                districtId,
                mandalId,
                body.season,
                body.year,
                body.area,
                body.rainfall,
                orNull(results.fertilizer_kg),
                orNull(results.pesticide_kg),
                orNull(results.yield_kg_per_acre),
                orNull(results.production_kg)
            ]
        );

    } catch (error) {
        console.log("Could not save prediction:", error.message);
    }
}

// =====================================
// PREDICTION APIs
// =====================================

app.post("/api/predict/fertilizer", async (req, res) => {
    if (commonFieldsAreMissing(req.body)) {
        return res.status(400).json({
            error: "Please fill in all fields."
        });
    }

    try {
        const fertilizerKg = await getFertilizer(req.body);

        const answer = {
            fertilizer_kg: fertilizerKg
        };

        await savePrediction(req.body, "fertilizer", answer);

        res.json(answer);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post("/api/predict/pesticide", async (req, res) => {
    if (commonFieldsAreMissing(req.body)) {
        return res.status(400).json({
            error: "Please fill in all fields."
        });
    }

    try {
        const pesticideKg = await getPesticide(req.body);

        const answer = {
            pesticide_kg: pesticideKg
        };

        await savePrediction(req.body, "pesticide", answer);

        res.json(answer);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post("/api/predict/yield", async (req, res) => {
    const body = req.body;

    if (commonFieldsAreMissing(body)) {
        return res.status(400).json({
            error: "Please fill in all fields."
        });
    }

    const fertilizerKg = Number(body.fertilizer_kg);
    const pesticideKg = Number(body.pesticide_kg);

    if (
        !Number.isFinite(fertilizerKg) ||
        !Number.isFinite(pesticideKg) ||
        fertilizerKg < 0 ||
        pesticideKg < 0
    ) {
        return res.status(400).json({
            error: "Enter fertilizer and pesticide amounts in kg (0 or more)."
        });
    }

    try {
        const yieldPerAcre = await getYield(
            body,
            fertilizerKg,
            pesticideKg
        );

        const answer = {
            yield_kg_per_acre: yieldPerAcre,
            production_kg: yieldPerAcre * body.area
        };

        await savePrediction(body, "yield", {
            fertilizer_kg: fertilizerKg,
            pesticide_kg: pesticideKg,
            yield_kg_per_acre: answer.yield_kg_per_acre,
            production_kg: answer.production_kg
        });

        res.json(answer);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post("/api/predict/combined", async (req, res) => {
    const body = req.body;

    if (commonFieldsAreMissing(body)) {
        return res.status(400).json({
            error: "Please fill in all fields."
        });
    }

    try {
        const fertilizerKg = await getFertilizer(body);
        const pesticideKg = await getPesticide(body);

        const yieldPerAcre = await getYield(
            body,
            fertilizerKg,
            pesticideKg
        );

        const answer = {
            fertilizer_kg: fertilizerKg,
            pesticide_kg: pesticideKg,
            yield_kg_per_acre: yieldPerAcre,
            production_kg: yieldPerAcre * body.area
        };

        await savePrediction(body, "combined", answer);

        res.json(answer);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// =====================================
// LOCATION APIs
// =====================================

app.get("/api/states", async (req, res) => {
    try {
        const [result] = await pool.query(
            "SELECT * FROM states ORDER BY state_name"
        );

        res.json(result);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/api/districts/:stateId", async (req, res) => {
    try {
        const [result] = await pool.query(
            `SELECT district_id, district_name
             FROM districts
             WHERE state_id = ?
             ORDER BY district_name`,
            [req.params.stateId]
        );

        res.json(result);

    } catch (error) {
        console.error("District API error:", error);
        res.status(500).json({ error: error.message });
    }
});

app.get("/api/mandals/:districtId", async (req, res) => {
    try {
        const [result] = await pool.query(
            `SELECT mandal_id, mandal_name
             FROM mandals
             WHERE district_id = ?
             ORDER BY mandal_name`,
            [req.params.districtId]
        );

        res.json(result);

    } catch (error) {
        console.error("Mandal API error:", error);
        res.status(500).json({ error: error.message });
    }
});

// =====================================
// CROP API
// =====================================

app.get("/api/crops", async (req, res) => {
    try {
        const [result] = await pool.query(
            "SELECT * FROM crops ORDER BY crop_name"
        );

        res.json(result);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// =====================================
// PREDICTION HISTORY API
// =====================================

app.get("/api/predictions", async (req, res) => {
    try {
        const [result] = await pool.query(
            `SELECT
                p.prediction_id,
                p.prediction_type,
                c.crop_name,
                s.state_name,
                d.district_name,
                m.mandal_name,
                p.season,
                p.crop_year,
                p.area_acres,
                p.annual_rainfall_mm,
                p.fertilizer_kg,
                p.pesticide_kg,
                p.yield_kg_per_acre,
                p.production_kg,
                p.actual_production_kg,
                p.created_at

             FROM predictions p

             JOIN crops c ON p.crop_id = c.crop_id
             JOIN states s ON p.state_id = s.state_id
             LEFT JOIN districts d ON p.district_id = d.district_id
             LEFT JOIN mandals m ON p.mandal_id = m.mandal_id

             ORDER BY p.created_at DESC
             LIMIT 50`
        );

        res.json(result);

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


// =====================================
// ANALYTICS API
// Optional filters: state_id, district_id, mandal_id
// =====================================

app.get("/api/analytics", async (req, res) => {
    try {
        const conditions = [];
        const values = [];

        const filters = [
            ["state_id", "p.state_id"],
            ["district_id", "p.district_id"],
            ["mandal_id", "p.mandal_id"]
        ];

        for (const [key, column] of filters) {
            if (req.query[key]) {
                const id = Number(req.query[key]);

                if (!Number.isInteger(id) || id <= 0) {
                    return res.status(400).json({
                        error: "Invalid " + key + "."
                    });
                }

                values.push(id);

                conditions.push(
                    column + " = ?"
                );
            }
        }

        const whereClause = conditions.length
            ? "WHERE " + conditions.join(" AND ")
            : "";

        const [summaryResult] = await pool.query(
            `SELECT
                COUNT(*) AS total_predictions,
                COALESCE(SUM(p.production_kg), 0) AS total_production_kg,
                COALESCE(AVG(p.yield_kg_per_acre), 0) AS average_yield,
                COALESCE(SUM(p.fertilizer_kg), 0) AS total_fertilizer_kg,
                COALESCE(SUM(p.pesticide_kg), 0) AS total_pesticide_kg
             FROM predictions p ${whereClause}`,
            values
        );

        const [cropResult] = await pool.query(
            `SELECT
                c.crop_name,
                COUNT(*) AS prediction_count,
                COALESCE(SUM(p.production_kg), 0) AS production_kg
             FROM predictions p
             JOIN crops c ON p.crop_id = c.crop_id
             ${whereClause}
             GROUP BY c.crop_name
             ORDER BY production_kg DESC`,
            values
        );

        const [seasonResult] = await pool.query(
            `SELECT
                COALESCE(p.season, 'Not specified') AS season,
                COUNT(*) AS prediction_count
             FROM predictions p ${whereClause}
             GROUP BY p.season
             ORDER BY prediction_count DESC`,
            values
        );

        const [monthlyResult] = await pool.query(
            `SELECT
                DATE_FORMAT(p.created_at, '%b %Y') AS month_label,

                DATE_FORMAT(p.created_at, '%Y-%m-01') AS month_date,

                COUNT(*) AS prediction_count

             FROM predictions p ${whereClause}

             GROUP BY month_date, month_label

             ORDER BY month_date ASC`,
            values
        );

        res.json({
            summary: summaryResult[0],
            cropWise: cropResult,
            seasonWise: seasonResult,
            monthlyTrend: monthlyResult
        });

    } catch (error) {
        console.error("Analytics error:", error);

        res.status(500).json({
            error: error.message
        });
    }
});


// =====================================
// STORAGE VALIDATION HELPERS
// =====================================

// Check whether State, District and Mandal belong together.

async function validateFacilityLocation(
    client,
    stateId,
    districtId,
    mandalId
) {
    const [result] = await client.query(
        `SELECT m.mandal_id
         FROM mandals m
         JOIN districts d ON m.district_id = d.district_id
         JOIN states s ON d.state_id = s.state_id
         WHERE s.state_id = ?
           AND d.district_id = ?
           AND m.mandal_id = ?`,
        [stateId, districtId, mandalId]
    );

    if (result.length === 0) {
        throw new Error(
            "The selected State, District and Mandal do not match."
        );
    }
}


// Validate and save all crop allocation rows.

async function saveFacilityCropRows(
    client,
    facilityId,
    cropRows,
    totalCapacity
) {
    if (!Array.isArray(cropRows) || cropRows.length === 0) {
        throw new Error("Add at least one crop allocation.");
    }

    const seenCropIds = new Set();
    let totalAllocated = 0;

    for (const row of cropRows) {
        const cropId = Number(row.crop_id);
        const allocated = Number(row.allocated_tonnes);
        const occupied = Number(row.occupied_tonnes);
        const reserved = Number(row.reserved_tonnes);

        if (!Number.isInteger(cropId) || cropId <= 0) {
            throw new Error("Invalid crop selected.");
        }

        if (seenCropIds.has(cropId)) {
            throw new Error("A crop cannot be added more than once.");
        }

        seenCropIds.add(cropId);

        if (
            !Number.isFinite(allocated) ||
            !Number.isFinite(occupied) ||
            !Number.isFinite(reserved) ||
            allocated < 0 ||
            occupied < 0 ||
            reserved < 0
        ) {
            throw new Error(
                "Capacity values must be valid numbers greater than or equal to zero."
            );
        }

        if (occupied + reserved > allocated) {
            throw new Error(
                "Occupied plus reserved capacity cannot exceed allocated capacity."
            );
        }

        totalAllocated += allocated;
    }

    if (totalAllocated > totalCapacity) {
        throw new Error(
            "Total crop allocation cannot exceed total facility capacity."
        );
    }

    const cropIds = Array.from(seenCropIds);

    const [cropCheck] = await client.query(
        `SELECT crop_id
         FROM crops
         WHERE crop_id IN (?)`,
        [cropIds]
    );

    if (cropCheck.length !== cropIds.length) {
        throw new Error("One or more selected crops do not exist.");
    }

    await client.query(
        `DELETE FROM facility_crop_capacity
         WHERE facility_id = ?`,
        [facilityId]
    );

    for (const row of cropRows) {
        await client.query(
            `INSERT INTO facility_crop_capacity
                (
                    facility_id,
                    crop_id,
                    allocated_tonnes,
                    occupied_tonnes,
                    reserved_tonnes
                )
             VALUES (?, ?, ?, ?, ?)`,
            [
                facilityId,
                Number(row.crop_id),
                Number(row.allocated_tonnes),
                Number(row.occupied_tonnes),
                Number(row.reserved_tonnes)
            ]
        );
    }
}


// Validate the main facility information.

function validateFacilityBody(body) {
    const facilityName =
        String(body.facility_name || "").trim();

    const facilityType = body.facility_type;

    const stateId = Number(body.state_id);
    const districtId = Number(body.district_id);
    const mandalId = Number(body.mandal_id);

    const totalCapacity =
        Number(body.total_capacity_tonnes);

    const status = body.status || "active";

    if (!facilityName) {
        throw new Error("Facility name is required.");
    }

    if (!["warehouse", "cold_storage"].includes(facilityType)) {
        throw new Error("Invalid facility type.");
    }

    if (
        !Number.isInteger(stateId) ||
        !Number.isInteger(districtId) ||
        !Number.isInteger(mandalId) ||
        stateId <= 0 ||
        districtId <= 0 ||
        mandalId <= 0
    ) {
        throw new Error(
            "Select a valid State, District and Mandal."
        );
    }

    if (
        !Number.isFinite(totalCapacity) ||
        totalCapacity <= 0
    ) {
        throw new Error(
            "Total capacity must be greater than zero."
        );
    }

    if (!["active", "inactive"].includes(status)) {
        throw new Error("Invalid facility status.");
    }

    return {
        facilityName,
        facilityType,
        stateId,
        districtId,
        mandalId,
        totalCapacity,
        address: String(body.address || "").trim(),
        contactNumber: String(body.contact_number || "").trim(),
        status
    };
}


// =====================================
// STORAGE API 1
// GET ALL FACILITIES
// Optional filter: ?mandal_id=123
// =====================================

app.get("/api/storage", async (req, res) => {
    try {
        const values = [];
        let whereClause = "";

        if (req.query.mandal_id) {
            const mandalId = Number(req.query.mandal_id);

            if (!Number.isInteger(mandalId) || mandalId <= 0) {
                return res.status(400).json({
                    error: "Invalid mandal ID."
                });
            }

            values.push(mandalId);
            whereClause = "WHERE rf.mandal_id = ?";
        }

        const [result] = await pool.query(
            `SELECT
                rf.facility_id,
                rf.facility_name,
                rf.facility_type,
                rf.state_id,
                rf.district_id,
                rf.mandal_id,
                rf.address,
                rf.total_capacity_tonnes,
                rf.contact_number,
                rf.status,
                rf.created_at,

                COALESCE(SUM(fc.allocated_tonnes), 0)
                    AS allocated_tonnes,

                COALESCE(SUM(fc.occupied_tonnes), 0)
                    AS occupied_tonnes,

                COALESCE(SUM(fc.reserved_tonnes), 0)
                    AS reserved_tonnes,

                COALESCE(
                    SUM(
                        fc.allocated_tonnes -
                        fc.occupied_tonnes -
                        fc.reserved_tonnes
                    ),
                    0
                ) AS available_tonnes

             FROM resource_facilities rf

             LEFT JOIN facility_crop_capacity fc
                ON rf.facility_id = fc.facility_id

             ${whereClause}

             GROUP BY rf.facility_id

             ORDER BY rf.facility_name`,
            values
        );

        res.json(result);

    } catch (error) {
        console.error("Storage list error:", error);

        res.status(500).json({
            error: error.message
        });
    }
});


// =====================================
// STORAGE API 2
// GET FACILITY DETAILS
// =====================================

app.get("/api/storage/:id", async (req, res) => {
    try {
        const facilityId = Number(req.params.id);

        if (!Number.isInteger(facilityId) || facilityId <= 0) {
            return res.status(400).json({
                error: "Invalid facility ID."
            });
        }

        const [facilityResult] = await pool.query(
            `SELECT *
             FROM resource_facilities
             WHERE facility_id = ?`,
            [facilityId]
        );

        if (facilityResult.length === 0) {
            return res.status(404).json({
                error: "Storage facility not found."
            });
        }

        const [cropResult] = await pool.query(
            `SELECT
                fc.capacity_id,
                fc.crop_id,
                c.crop_name,
                fc.allocated_tonnes,
                fc.occupied_tonnes,
                fc.reserved_tonnes,

                (
                    fc.allocated_tonnes -
                    fc.occupied_tonnes -
                    fc.reserved_tonnes
                ) AS available_tonnes

             FROM facility_crop_capacity fc

             JOIN crops c ON fc.crop_id = c.crop_id

             WHERE fc.facility_id = ?

             ORDER BY c.crop_name`,
            [facilityId]
        );

        res.json({
            facility: facilityResult[0],
            crop_capacities: cropResult
        });

    } catch (error) {
        console.error("Storage details error:", error);

        res.status(500).json({
            error: error.message
        });
    }
});


// =====================================
// STORAGE API 3
// CREATE NEW FACILITY
// =====================================

app.post("/api/storage", async (req, res) => {
    const client = await pool.getConnection();

    try {
        const facility = validateFacilityBody(req.body);

        await client.beginTransaction();

        await validateFacilityLocation(
            client,
            facility.stateId,
            facility.districtId,
            facility.mandalId
        );

        const [result] = await client.query(
            `INSERT INTO resource_facilities
                (
                    facility_name,
                    facility_type,
                    state_id,
                    district_id,
                    mandal_id,
                    address,
                    total_capacity_tonnes,
                    contact_number,
                    status
                )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                facility.facilityName,
                facility.facilityType,
                facility.stateId,
                facility.districtId,
                facility.mandalId,
                facility.address,
                facility.totalCapacity,
                facility.contactNumber,
                facility.status
            ]
        );

        const newFacility = { facility_id: result.insertId };

        await saveFacilityCropRows(
            client,
            newFacility.facility_id,
            req.body.crop_capacities,
            facility.totalCapacity
        );

        await client.commit();

        res.status(201).json({
            message: "Storage facility created successfully.",
            facility_id: newFacility.facility_id
        });

    } catch (error) {
        await client.rollback();

        console.error("Create storage error:", error);

        res.status(400).json({
            error: error.message
        });

    } finally {
        client.release();
    }
});


// =====================================
// STORAGE API 4
// UPDATE FACILITY AND CROP ALLOCATIONS
// =====================================

app.put("/api/storage/:id", async (req, res) => {
    const client = await pool.getConnection();

    try {
        const facilityId = Number(req.params.id);

        if (!Number.isInteger(facilityId) || facilityId <= 0) {
            return res.status(400).json({
                error: "Invalid facility ID."
            });
        }

        const facility = validateFacilityBody(req.body);

        await client.beginTransaction();

        const [existing] = await client.query(
            `SELECT facility_id
             FROM resource_facilities
             WHERE facility_id = ?
             FOR UPDATE`,
            [facilityId]
        );

        if (existing.length === 0) {
            throw new Error("Storage facility not found.");
        }

        await validateFacilityLocation(
            client,
            facility.stateId,
            facility.districtId,
            facility.mandalId
        );

        await client.query(
            `UPDATE resource_facilities
             SET
                facility_name = ?,
                facility_type = ?,
                state_id = ?,
                district_id = ?,
                mandal_id = ?,
                address = ?,
                total_capacity_tonnes = ?,
                contact_number = ?,
                status = ?

             WHERE facility_id = ?`,
            [
                facility.facilityName,
                facility.facilityType,
                facility.stateId,
                facility.districtId,
                facility.mandalId,
                facility.address,
                facility.totalCapacity,
                facility.contactNumber,
                facility.status,
                facilityId
            ]
        );

        await saveFacilityCropRows(
            client,
            facilityId,
            req.body.crop_capacities,
            facility.totalCapacity
        );

        await client.commit();

        res.json({
            message: "Storage facility updated successfully."
        });

    } catch (error) {
        await client.rollback();

        console.error("Update storage error:", error);

        res.status(400).json({
            error: error.message
        });

    } finally {
        client.release();
    }
});


// =====================================
// STORAGE API 5
// UPDATE ONLY CROP CAPACITIES
// =====================================

app.put("/api/storage/:id/crops", async (req, res) => {
    const client = await pool.getConnection();

    try {
        const facilityId = Number(req.params.id);

        if (!Number.isInteger(facilityId) || facilityId <= 0) {
            return res.status(400).json({
                error: "Invalid facility ID."
            });
        }

        await client.beginTransaction();

        const [facilityResult] = await client.query(
            `SELECT total_capacity_tonnes
             FROM resource_facilities
             WHERE facility_id = ?
             FOR UPDATE`,
            [facilityId]
        );

        if (facilityResult.length === 0) {
            throw new Error("Storage facility not found.");
        }

        const totalCapacity =
            Number(facilityResult[0].total_capacity_tonnes);

        await saveFacilityCropRows(
            client,
            facilityId,
            req.body.crop_capacities,
            totalCapacity
        );

        await client.commit();

        res.json({
            message: "Crop capacities updated successfully."
        });

    } catch (error) {
        await client.rollback();

        console.error("Crop capacity update error:", error);

        res.status(400).json({
            error: error.message
        });

    } finally {
        client.release();
    }
});


// =====================================
// STORAGE API 6
// DELETE FACILITY
// =====================================

app.delete("/api/storage/:id", async (req, res) => {
    const client = await pool.getConnection();

    try {
        const facilityId = Number(req.params.id);

        if (!Number.isInteger(facilityId) || facilityId <= 0) {
            return res.status(400).json({
                error: "Invalid facility ID."
            });
        }

        await client.beginTransaction();

        const [result] = await client.query(
            `DELETE FROM resource_facilities
             WHERE facility_id = ?`,
            [facilityId]
        );

        if (result.affectedRows === 0) {
            throw new Error("Storage facility not found.");
        }

        await client.commit();

        res.json({
            message: "Storage facility deleted successfully."
        });

    } catch (error) {
        await client.rollback();

        console.error("Delete storage error:", error);

        res.status(400).json({
            error: error.message
        });

    } finally {
        client.release();
    }
});


// =====================================
// START SERVER
// =====================================

app.listen(PORT, () => {
    console.log(
        "Croplytics server is running on port " + PORT
    );
});