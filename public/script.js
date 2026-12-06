// =====================================
// COMMON HELPERS
// =====================================

function formatNumber(number) {
    return Number(number).toLocaleString("en-IN", {
        maximumFractionDigits: 2
    });
}

async function fetchJSON(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Something went wrong.");
    }

    return data;
}

// =====================================
// DROPDOWN LISTS
// =====================================

const seasons = [
    "Whole Year",
    "Kharif",
    "Rabi",
    "Autumn",
    "Summer",
    "Winter"
];

function fillDropdown(selectId, items) {
    const dropdown = document.getElementById(selectId);

    for (const item of items) {
        const option = document.createElement("option");
        option.value = item;
        option.textContent = item;
        dropdown.appendChild(option);
    }
}

fillDropdown("season", seasons);

// =====================================
// LOAD STATES AND CROPS
// =====================================

async function loadStates() {
    const dropdown = document.getElementById("state");

    try {
        const states = await fetchJSON("/api/states");

        dropdown.innerHTML = '<option value="">Select State</option>';

        states.forEach(state => {
            const option = document.createElement("option");
            option.value = state.state_name;
            option.textContent = state.state_name;
            dropdown.appendChild(option);
        });

    } catch (error) {
        document.getElementById("message").textContent =
            "Could not load states from the database.";
    }
}

let availableCrops = [];

async function loadCrops() {
    const dropdown = document.getElementById("crop");

    try {
        availableCrops = await fetchJSON("/api/crops");

        dropdown.innerHTML = '<option value="">Select Crop</option>';

        availableCrops.forEach(crop => {
            const option = document.createElement("option");
            option.value = crop.ml_crop_name;
            option.textContent = crop.crop_name;
            dropdown.appendChild(option);
        });

    } catch (error) {
        document.getElementById("message").textContent =
            "Could not load crops from the database.";
    }
}

loadStates();
loadCrops();


// =====================================
// ANALYTICS MODULE
// =====================================

let analyticsCharts = {};

function destroyAnalyticsChart(chartName) {
    if (analyticsCharts[chartName]) {
        analyticsCharts[chartName].destroy();
        delete analyticsCharts[chartName];
    }
}

function createAnalyticsChart(chartName, canvasId, config) {
    const canvas = document.getElementById(canvasId);

    if (!canvas || typeof Chart === "undefined") {
        return;
    }

    destroyAnalyticsChart(chartName);
    analyticsCharts[chartName] = new Chart(canvas, config);
}

function getAnalyticsLocationParams() {
    const params = new URLSearchParams();

    const stateId = document.getElementById("location-state").value;
    const districtId = document.getElementById("location-district").value;
    const mandalId = document.getElementById("location-mandal").value;

    if (stateId) params.set("state_id", stateId);
    if (districtId) params.set("district_id", districtId);
    if (mandalId) params.set("mandal_id", mandalId);

    return params.toString();
}

function updateAnalyticsLocationLabel() {
    const state = document.getElementById("location-state")
        .selectedOptions[0]?.text || "";

    const district = document.getElementById("location-district")
        .selectedOptions[0]?.text || "";

    const mandal = document.getElementById("location-mandal")
        .selectedOptions[0]?.text || "";

    const parts = [mandal, district, state].filter(
        (name, index) =>
            name &&
            name !== [
                "Select Mandal",
                "Select District",
                "Select State"
            ][index]
    );

    document.getElementById("analytics-location-label").textContent =
        parts.length
            ? "Showing data for " + parts.join(", ") + "."
            : "Showing data for all locations.";
}

async function loadAnalytics() {
    const message = document.getElementById("analytics-message");

    message.textContent = "Loading analytics...";
    updateAnalyticsLocationLabel();

    try {
        const query = getAnalyticsLocationParams();

        const url = query
            ? "/api/analytics?" + query
            : "/api/analytics";

        const data = await fetchJSON(url);
        const summary = data.summary || {};

        // -------------------------------------
        // Update summary cards
        // -------------------------------------

        document.getElementById("analytics-total").textContent =
            formatNumber(summary.total_predictions || 0);

        document.getElementById("analytics-production").textContent =
            formatNumber(
                (Number(summary.total_production_kg) || 0) / 1000
            );

        document.getElementById("analytics-yield").textContent =
            formatNumber(summary.average_yield || 0);

        document.getElementById("analytics-fertilizer").textContent =
            formatNumber(summary.total_fertilizer_kg || 0);

        document.getElementById("analytics-pesticide").textContent =
            formatNumber(summary.total_pesticide_kg || 0);

        // -------------------------------------
        // Crop-wise production chart
        // -------------------------------------

        createAnalyticsChart("crop", "crop-production-chart", {
            type: "bar",

            data: {
                labels: data.cropWise.map(item => item.crop_name),

                datasets: [{
                    label: "Production (tonnes)",

                    data: data.cropWise.map(
                        item => Number(item.production_kg || 0) / 1000
                    )
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,

                plugins: {
                    legend: {
                        display: true
                    }
                },

                scales: {
                    y: {
                        beginAtZero: true
                    }
                }
            }
        });

        // -------------------------------------
        // Season-wise prediction chart
        // -------------------------------------

        createAnalyticsChart("season", "season-chart", {
            type: "doughnut",

            data: {
                labels: data.seasonWise.map(
                    item => item.season || "Not specified"
                ),

                datasets: [{
                    label: "Predictions",

                    data: data.seasonWise.map(
                        item => Number(item.prediction_count || 0)
                    )
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false
            }
        });

        // -------------------------------------
        // Monthly prediction trend
        // -------------------------------------

        createAnalyticsChart("monthly", "monthly-chart", {
            type: "line",

            data: {
                labels: data.monthlyTrend.map(
                    item => item.month_label
                ),

                datasets: [{
                    label: "Predictions",

                    data: data.monthlyTrend.map(
                        item => Number(item.prediction_count || 0)
                    ),

                    tension: 0.25
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,

                scales: {
                    y: {
                        beginAtZero: true,

                        ticks: {
                            precision: 0
                        }
                    }
                }
            }
        });

        // -------------------------------------
        // Storage capacity chart
        // -------------------------------------

        const storageQuery =
            document.getElementById("location-mandal").value
                ? "?mandal_id=" +
                  encodeURIComponent(
                      document.getElementById("location-mandal").value
                  )
                : "";

        const facilities = await fetchJSON(
            "/api/storage" + storageQuery
        );

        const allocated = facilities.reduce(
            (sum, item) =>
                sum + Number(item.allocated_tonnes || 0),
            0
        );

        const occupied = facilities.reduce(
            (sum, item) =>
                sum + Number(item.occupied_tonnes || 0),
            0
        );

        const reserved = facilities.reduce(
            (sum, item) =>
                sum + Number(item.reserved_tonnes || 0),
            0
        );

        const available = facilities.reduce(
            (sum, item) =>
                sum + Number(item.available_tonnes || 0),
            0
        );

        createAnalyticsChart("storage", "storage-chart", {
            type: "bar",

            data: {
                labels: [
                    "Occupied",
                    "Reserved",
                    "Available"
                ],

                datasets: [{
                    label: "Capacity (tonnes)",

                    data: [
                        occupied,
                        reserved,
                        available
                    ]
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,

                scales: {
                    y: {
                        beginAtZero: true
                    }
                }
            }
        });

        document.getElementById(
            "storage-analytics-message"
        ).textContent =
            facilities.length +
            " facilities | Allocated capacity: " +
            formatNumber(allocated) +
            " tonnes.";

        message.textContent =
            Number(summary.total_predictions) > 0
                ? "Analytics updated successfully."
                : "No prediction records found for this location yet. Charts will populate after predictions are saved.";

    } catch (error) {
        console.error("Analytics loading error:", error);

        message.textContent =
            "Could not load analytics: " + error.message;
    }
}


// =====================================
// TAB SWITCHING
// =====================================

const tabButtons = document.querySelectorAll(".tab-button");
const tabContents = document.querySelectorAll(".tab-content");

tabButtons.forEach(button => {
    button.addEventListener("click", function () {

        tabButtons.forEach(item =>
            item.classList.remove("active")
        );

        tabContents.forEach(item =>
            item.classList.remove("active")
        );

        button.classList.add("active");

        document.getElementById(
            button.dataset.tab
        ).classList.add("active");

        if (button.dataset.tab === "dashboard") {
            loadDashboardStorage();
        }

        if (button.dataset.tab === "history") {
            loadHistory();
        }

        if (button.dataset.tab === "storage") {
            loadStorageFacilities();
        }

        if (button.dataset.tab === "analytics") {
            loadAnalytics();
        }
    });
});


// =====================================
// PREDICTION MODE
// =====================================

const modeDescriptions = {
    fertilizer: "Estimate the fertilizer needed for the area.",

    pesticide: "Estimate the pesticide needed for the area.",

    yield: "Estimate yield and production using the fertilizer and pesticide amounts you already know.",

    combined: "Estimate fertilizer and pesticide first, then use them to estimate yield and production."
};

function getMode() {
    return document.querySelector(
        'input[name="mode"]:checked'
    ).value;
}

function updateFormForMode() {
    const mode = getMode();

    const yieldInputs =
        document.getElementById("yield-inputs");

    const fertilizerInput =
        document.getElementById("fertilizer-input");

    const pesticideInput =
        document.getElementById("pesticide-input");

    document.getElementById("mode-description").textContent =
        modeDescriptions[mode];

    if (mode === "yield") {
        yieldInputs.classList.remove("hidden");

        fertilizerInput.required = true;
        pesticideInput.required = true;

    } else {
        yieldInputs.classList.add("hidden");

        fertilizerInput.required = false;
        pesticideInput.required = false;
    }

    document.getElementById("results").classList.add("hidden");
    document.getElementById("message").textContent = "";
}

document.querySelectorAll('input[name="mode"]').forEach(radio => {
    radio.addEventListener("change", updateFormForMode);
});

updateFormForMode();


// =====================================
// PREDICTION RESULT ROWS
// =====================================

function showRow(rowId, resultId, value, unit) {
    const row = document.getElementById(rowId);

    if (value === undefined || value === null) {
        row.classList.add("hidden");

    } else {
        row.classList.remove("hidden");

        document.getElementById(resultId).textContent =
            formatNumber(value) + " " + unit;
    }
}


// =====================================
// PREDICTION FORM
// =====================================

const form = document.getElementById("prediction-form");

form.addEventListener("submit", async function (event) {
    event.preventDefault();

    const button = document.getElementById("predict-button");
    const message = document.getElementById("message");
    const results = document.getElementById("results");

    const mode = getMode();

    const crop = document.getElementById("crop").value;

    const cropName =
        document.getElementById("crop")
            .selectedOptions[0].textContent;

    const season = document.getElementById("season").value;
    const state = document.getElementById("state").value;

    const year = Number(document.getElementById("year").value);
    const area = Number(document.getElementById("area").value);
    const rainfall = Number(document.getElementById("rainfall").value);

    const requestData = {
        crop,
        season,
        state,
        year,
        area,
        rainfall,

        district_id: locationDistrict.value || null,
        mandal_id: locationMandal.value || null
    };

    if (mode === "yield") {
        requestData.fertilizer_kg =
            Number(document.getElementById("fertilizer-input").value);

        requestData.pesticide_kg =
            Number(document.getElementById("pesticide-input").value);
    }

    button.disabled = true;

    message.textContent =
        "Loading... the prediction server may take up to a minute to wake up.";

    results.classList.add("hidden");

    try {
        const data = await fetchJSON("/api/predict/" + mode, {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify(requestData)
        });

        showRow(
            "row-fertilizer",
            "fertilizer-result",
            data.fertilizer_kg,
            "kg"
        );

        showRow(
            "row-pesticide",
            "pesticide-result",
            data.pesticide_kg,
            "kg"
        );

        showRow(
            "row-yield",
            "yield-result",
            data.yield_kg_per_acre,
            "kg per acre"
        );

        if (data.production_kg !== undefined) {
            const productionTonnes =
                data.production_kg / 1000;

            showRow(
                "row-production",
                "production-result",
                data.production_kg,
                "kg (" + formatNumber(productionTonnes) + " tonnes)"
            );

            document.getElementById("card-production").textContent =
                formatNumber(productionTonnes) + " t";

            document.getElementById("card-production-sub").textContent =
                cropName + ", " + season + ", " + state +
                " (" + year + ") - model estimate";

        } else {
            showRow(
                "row-production",
                "production-result",
                undefined,
                ""
            );
        }

        if (data.fertilizer_kg !== undefined) {
            document.getElementById("card-fertilizer").textContent =
                formatNumber(data.fertilizer_kg) + " kg";
        }

        if (data.pesticide_kg !== undefined) {
            document.getElementById("card-pesticide").textContent =
                formatNumber(data.pesticide_kg) + " kg";
        }

        message.textContent = "";
        results.classList.remove("hidden");

    } catch (error) {
        message.textContent =
            "Something went wrong: " + error.message;
    }

    button.disabled = false;
});


// =====================================
// PREDICTION HISTORY
// =====================================

async function loadHistory() {
    const tableBody =
        document.getElementById("history-table-body");

    const message =
        document.getElementById("history-message");

    message.textContent = "Loading prediction history...";
    tableBody.innerHTML = "";

    try {
        const predictions = await fetchJSON("/api/predictions");

        if (predictions.length === 0) {
            message.textContent = "No saved predictions found.";
            return;
        }

        message.textContent =
            `Total records: ${predictions.length}`;

        predictions.forEach((prediction, index) => {
            const row = document.createElement("tr");

            const values = [
                predictions.length - index,
                prediction.crop_name,
                prediction.state_name,
                prediction.prediction_type,
                prediction.season,
                prediction.crop_year,

                prediction.fertilizer_kg != null
                    ? formatNumber(prediction.fertilizer_kg)
                    : "-",

                prediction.pesticide_kg != null
                    ? formatNumber(prediction.pesticide_kg)
                    : "-",

                prediction.yield_kg_per_acre != null
                    ? formatNumber(prediction.yield_kg_per_acre)
                    : "-",

                prediction.production_kg != null
                    ? formatNumber(prediction.production_kg)
                    : "-",

                prediction.created_at
                    ? new Date(prediction.created_at)
                        .toLocaleString("en-IN")
                    : "-"
            ];

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value ?? "-";
                row.appendChild(cell);
            });

            tableBody.appendChild(row);
        });

    } catch (error) {
        message.textContent =
            "Error loading history: " + error.message;

        console.error(error);
    }
}


// =====================================
// WORKING LOCATION DROPDOWNS
// =====================================

const locationState =
    document.getElementById("location-state");

const locationDistrict =
    document.getElementById("location-district");

const locationMandal =
    document.getElementById("location-mandal");

let workingLocation = {
    stateId: null,
    stateName: "",

    districtId: null,
    districtName: "",

    mandalId: null,
    mandalName: ""
};

function updateWorkingLocation() {
    workingLocation = {
        stateId: locationState.value || null,
        stateName: locationState.selectedOptions[0]?.text || "",

        districtId: locationDistrict.value || null,
        districtName: locationDistrict.selectedOptions[0]?.text || "",

        mandalId: locationMandal.value || null,
        mandalName: locationMandal.selectedOptions[0]?.text || ""
    };
}

function getWorkingLocation() {
    return { ...workingLocation };
}

async function loadLocationStates() {
    try {
        const states = await fetchJSON("/api/states");

        locationState.innerHTML =
            '<option value="">Select State</option>';

        states.forEach(state => {
            const option = document.createElement("option");

            option.value = state.state_id;
            option.textContent = state.state_name;

            locationState.appendChild(option);
        });

    } catch (error) {
        console.error("State loading error:", error);
    }
}

locationState.addEventListener("change", async function () {
    locationDistrict.innerHTML =
        '<option value="">Select District</option>';

    locationMandal.innerHTML =
        '<option value="">Select Mandal</option>';

    locationDistrict.disabled = true;
    locationMandal.disabled = true;

    updateWorkingLocation();

    const selectedStateName =
        this.selectedOptions[0]?.text || "";

    const matchingOption = Array.from(
        document.getElementById("state").options
    ).find(option =>
        option.text.trim() === selectedStateName
    );

    document.getElementById("state").value =
        matchingOption ? matchingOption.value : "";

    if (!this.value) {
        loadStorageFacilities();
        return;
    }

    try {
        const districts = await fetchJSON(
            `/api/districts/${this.value}`
        );

        districts.forEach(district => {
            const option = document.createElement("option");

            option.value = district.district_id;
            option.textContent = district.district_name;

            locationDistrict.appendChild(option);
        });

        locationDistrict.disabled = false;

    } catch (error) {
        console.error("District loading error:", error);
    }

    updateWorkingLocation();
    loadStorageFacilities();
});

locationDistrict.addEventListener("change", async function () {
    locationMandal.innerHTML =
        '<option value="">Select Mandal</option>';

    locationMandal.disabled = true;

    updateWorkingLocation();

    if (!this.value) {
        loadStorageFacilities();
        return;
    }

    try {
        const mandals = await fetchJSON(
            `/api/mandals/${this.value}`
        );

        mandals.forEach(mandal => {
            const option = document.createElement("option");

            option.value = mandal.mandal_id;
            option.textContent = mandal.mandal_name;

            locationMandal.appendChild(option);
        });

        locationMandal.disabled = false;

    } catch (error) {
        console.error("Mandal loading error:", error);
    }

    updateWorkingLocation();
    loadStorageFacilities();
});

locationMandal.addEventListener("change", function () {
    updateWorkingLocation();
    loadStorageFacilities();
});

loadLocationStates();


// =====================================
// STORAGE MODULE
// =====================================

const storageForm =
    document.getElementById("storage-form");

const cropCapacityRows =
    document.getElementById("crop-capacity-rows");

const storageFormMessage =
    document.getElementById("storage-form-message");

const facilityIdInput =
    document.getElementById("facility-id");

const facilityTotalInput =
    document.getElementById("facility-total-capacity");

let editingFacility = false;


// -------------------------------------
// Storage messages
// -------------------------------------

function setStorageMessage(message, type = "") {
    storageFormMessage.textContent = message;
    storageFormMessage.className = "form-message " + type;
}


// -------------------------------------
// Create a crop allocation row
// -------------------------------------

function addCropCapacityRow(data = {}) {
    const row = document.createElement("tr");

    const cropCell = document.createElement("td");
    const cropSelect = document.createElement("select");

    cropSelect.className = "capacity-crop";
    cropSelect.required = true;

    const defaultOption = document.createElement("option");

    defaultOption.value = "";
    defaultOption.textContent = "Select Crop";

    cropSelect.appendChild(defaultOption);

    availableCrops.forEach(crop => {
        const option = document.createElement("option");

        option.value = crop.crop_id;
        option.textContent = crop.crop_name;

        cropSelect.appendChild(option);
    });

    if (data.crop_id) {
        cropSelect.value = data.crop_id;
    }

    cropCell.appendChild(cropSelect);

    const allocatedCell = document.createElement("td");
    const allocatedInput = document.createElement("input");

    allocatedInput.type = "number";
    allocatedInput.min = "0";
    allocatedInput.step = "0.01";
    allocatedInput.className = "capacity-allocated";
    allocatedInput.value = data.allocated_tonnes ?? 0;
    allocatedInput.required = true;

    allocatedCell.appendChild(allocatedInput);

    const occupiedCell = document.createElement("td");
    const occupiedInput = document.createElement("input");

    occupiedInput.type = "number";
    occupiedInput.min = "0";
    occupiedInput.step = "0.01";
    occupiedInput.className = "capacity-occupied";
    occupiedInput.value = data.occupied_tonnes ?? 0;
    occupiedInput.required = true;

    occupiedCell.appendChild(occupiedInput);

    const reservedCell = document.createElement("td");
    const reservedInput = document.createElement("input");

    reservedInput.type = "number";
    reservedInput.min = "0";
    reservedInput.step = "0.01";
    reservedInput.className = "capacity-reserved";
    reservedInput.value = data.reserved_tonnes ?? 0;
    reservedInput.required = true;

    reservedCell.appendChild(reservedInput);

    const actionCell = document.createElement("td");
    const removeButton = document.createElement("button");

    removeButton.type = "button";
    removeButton.className = "danger-button";
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", function () {
        row.remove();
        updateCapacitySummary();
    });

    actionCell.appendChild(removeButton);

    row.appendChild(cropCell);
    row.appendChild(allocatedCell);
    row.appendChild(occupiedCell);
    row.appendChild(reservedCell);
    row.appendChild(actionCell);

    cropCapacityRows.appendChild(row);

    row.querySelectorAll("input").forEach(input => {
        input.addEventListener("input", updateCapacitySummary);
    });

    updateCapacitySummary();
}


// -------------------------------------
// Capacity calculation
// -------------------------------------

function updateCapacitySummary() {
    const totalCapacity =
        Number(facilityTotalInput.value) || 0;

    let totalAllocated = 0;

    document.querySelectorAll(".capacity-allocated").forEach(input => {
        totalAllocated += Number(input.value) || 0;
    });

    const unallocated =
        totalCapacity - totalAllocated;

    document.getElementById("form-total-capacity").textContent =
        formatNumber(totalCapacity) + " t";

    document.getElementById("form-total-allocated").textContent =
        formatNumber(totalAllocated) + " t";

    document.getElementById("form-unallocated").textContent =
        formatNumber(unallocated) + " t";

    const unallocatedElement =
        document.getElementById("form-unallocated");

    unallocatedElement.style.color =
        unallocated < 0 ? "#c62828" : "#1b5e20";
}

facilityTotalInput.addEventListener(
    "input",
    updateCapacitySummary
);


// -------------------------------------
// Reset the storage form
// -------------------------------------

function resetStorageForm() {
    storageForm.reset();

    facilityIdInput.value = "";
    cropCapacityRows.innerHTML = "";

    document.getElementById("facility-status").value =
        "active";

    document.getElementById("storage-form-heading").textContent =
        "Add New Storage";

    document.getElementById("save-storage-button").textContent =
        "Save Facility";

    document.getElementById("cancel-edit-button")
        .classList.add("hidden");

    editingFacility = false;

    setStorageMessage("");
    updateCapacitySummary();
}


// -------------------------------------
// Add crop button
// -------------------------------------

document.getElementById("add-crop-row")
    .addEventListener("click", function () {

        if (availableCrops.length === 0) {
            setStorageMessage(
                "Crop list is not available. Please refresh the page.",
                "error"
            );

            return;
        }

        addCropCapacityRow();
    });


// -------------------------------------
// New facility button
// -------------------------------------

document.getElementById("new-storage-button")
    .addEventListener("click", function () {

        resetStorageForm();

        document.getElementById("storage-form-panel")
            .scrollIntoView({ behavior: "smooth" });
    });

document.getElementById("cancel-edit-button")
    .addEventListener("click", resetStorageForm);


// -------------------------------------
// Collect crop allocation values
// -------------------------------------

function collectCropCapacityRows() {
    const rows = [];

    cropCapacityRows.querySelectorAll("tr").forEach(row => {
        rows.push({
            crop_id: Number(
                row.querySelector(".capacity-crop").value
            ),

            allocated_tonnes: Number(
                row.querySelector(".capacity-allocated").value
            ),

            occupied_tonnes: Number(
                row.querySelector(".capacity-occupied").value
            ),

            reserved_tonnes: Number(
                row.querySelector(".capacity-reserved").value
            )
        });
    });

    return rows;
}


// -------------------------------------
// Validate crop allocation values
// -------------------------------------

function validateStorageForm() {
    const totalCapacity =
        Number(facilityTotalInput.value);

    const rows = collectCropCapacityRows();

    if (
        !locationState.value ||
        !locationDistrict.value ||
        !locationMandal.value
    ) {
        throw new Error(
            "Please select State, District and Mandal in Working Location."
        );
    }

    if (
        !Number.isFinite(totalCapacity) ||
        totalCapacity <= 0
    ) {
        throw new Error("Enter a valid total capacity.");
    }

    if (rows.length === 0) {
        throw new Error("Add at least one crop allocation.");
    }

    const selectedCrops = new Set();
    let totalAllocated = 0;

    for (const row of rows) {
        if (
            !Number.isInteger(row.crop_id) ||
            row.crop_id <= 0
        ) {
            throw new Error("Select a crop for every row.");
        }

        if (selectedCrops.has(row.crop_id)) {
            throw new Error(
                "A crop cannot be added more than once."
            );
        }

        selectedCrops.add(row.crop_id);

        if (
            !Number.isFinite(row.allocated_tonnes) ||
            !Number.isFinite(row.occupied_tonnes) ||
            !Number.isFinite(row.reserved_tonnes) ||
            row.allocated_tonnes < 0 ||
            row.occupied_tonnes < 0 ||
            row.reserved_tonnes < 0
        ) {
            throw new Error(
                "Capacity values must be zero or greater."
            );
        }

        if (
            row.occupied_tonnes + row.reserved_tonnes >
            row.allocated_tonnes
        ) {
            throw new Error(
                "Occupied plus reserved capacity cannot exceed allocated capacity."
            );
        }

        totalAllocated += row.allocated_tonnes;
    }

    if (totalAllocated > totalCapacity) {
        throw new Error(
            "Total crop allocation cannot exceed the facility's total capacity."
        );
    }

    return rows;
}


// -------------------------------------
// Save or update facility
// -------------------------------------

storageForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const saveButton =
        document.getElementById("save-storage-button");

    try {
        const cropRows = validateStorageForm();

        const payload = {
            facility_name:
                document.getElementById("facility-name").value.trim(),

            facility_type:
                document.getElementById("facility-type").value,

            state_id: Number(locationState.value),
            district_id: Number(locationDistrict.value),
            mandal_id: Number(locationMandal.value),

            total_capacity_tonnes:
                Number(facilityTotalInput.value),

            contact_number:
                document.getElementById("facility-contact").value.trim(),

            address:
                document.getElementById("facility-address").value.trim(),

            status:
                document.getElementById("facility-status").value,

            crop_capacities: cropRows
        };

        if (!payload.facility_name) {
            throw new Error("Enter a facility name.");
        }

        if (!payload.facility_type) {
            throw new Error("Select a facility type.");
        }

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        let url = "/api/storage";
        let method = "POST";

        if (editingFacility && facilityIdInput.value) {
            url = `/api/storage/${facilityIdInput.value}`;
            method = "PUT";
        }

        await fetchJSON(url, {
            method,

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify(payload)
        });

        setStorageMessage(
            editingFacility
                ? "Facility updated successfully."
                : "New facility registered successfully.",
            "success"
        );

        resetStorageForm();

        await loadStorageFacilities();

    } catch (error) {
        setStorageMessage(error.message, "error");

    } finally {
        saveButton.disabled = false;

        saveButton.textContent =
            editingFacility
                ? "Update Facility"
                : "Save Facility";
    }
});


// -------------------------------------
// Load all facilities for selected mandal
// -------------------------------------

async function loadStorageFacilities() {
    loadDashboardStorage();

    const tableBody =
        document.getElementById("storage-table-body");

    const message =
        document.getElementById("storage-list-message");

    tableBody.innerHTML = "";

    const location = getWorkingLocation();

    const locationLabel =
        document.getElementById("storage-location-label");

    if (
        location.stateName &&
        location.districtName &&
        location.mandalName
    ) {
        locationLabel.textContent =
            location.mandalName + ", " +
            location.districtName + ", " +
            location.stateName;

    } else {
        locationLabel.textContent =
            "Select a working location to view facilities.";
    }

    if (!location.mandalId) {
        message.textContent =
            "Select a State, District and Mandal to view storage facilities.";

        updateStorageSummary([]);
        return;
    }

    message.textContent =
        "Loading storage facilities...";

    try {
        const facilities = await fetchJSON(
            `/api/storage?mandal_id=${location.mandalId}`
        );

        updateStorageSummary(facilities);

        if (facilities.length === 0) {
            message.textContent =
                "No storage facilities registered in this mandal yet.";

            return;
        }

        message.textContent =
            `Showing ${facilities.length} storage facility/facilities.`;

        facilities.forEach(facility => {
            const row = document.createElement("tr");

            const values = [
                facility.facility_name,

                facility.facility_type === "cold_storage"
                    ? "Cold Storage"
                    : "Warehouse",

                formatNumber(facility.total_capacity_tonnes) + " t",
                formatNumber(facility.allocated_tonnes) + " t",
                formatNumber(facility.occupied_tonnes) + " t",
                formatNumber(facility.available_tonnes) + " t"
            ];

            values.forEach(value => {
                const cell = document.createElement("td");

                cell.textContent = value;
                row.appendChild(cell);
            });

            const statusCell =
                document.createElement("td");

            statusCell.textContent = facility.status;

            statusCell.className =
                facility.status === "active"
                    ? "status-active"
                    : "status-inactive";

            row.appendChild(statusCell);

            const actionCell =
                document.createElement("td");

            const editButton =
                document.createElement("button");

            editButton.type = "button";
            editButton.className = "view-button";
            editButton.textContent = "Manage";

            editButton.addEventListener("click", function () {
                loadFacilityForEditing(facility.facility_id);
            });

            actionCell.appendChild(editButton);
            row.appendChild(actionCell);

            tableBody.appendChild(row);
        });

    } catch (error) {
        message.textContent =
            "Could not load storage facilities: " + error.message;

        updateStorageSummary([]);
    }
}


// -------------------------------------
// Update storage summary cards
// -------------------------------------

function updateStorageSummary(facilities) {
    let totalCapacity = 0;
    let totalAllocated = 0;
    let totalOccupied = 0;

    facilities.forEach(facility => {
        totalCapacity +=
            Number(facility.total_capacity_tonnes) || 0;

        totalAllocated +=
            Number(facility.allocated_tonnes) || 0;

        totalOccupied +=
            Number(facility.occupied_tonnes) || 0;
    });

    document.getElementById("storage-total-facilities").textContent =
        facilities.length;

    document.getElementById("storage-total-capacity").textContent =
        formatNumber(totalCapacity) + " t";

    document.getElementById("storage-total-allocated").textContent =
        formatNumber(totalAllocated) + " t";

    document.getElementById("storage-total-occupied").textContent =
        formatNumber(totalOccupied) + " t";
}


// -------------------------------------
// Load facility details into edit form
// -------------------------------------

async function loadFacilityForEditing(facilityId) {
    try {
        const data = await fetchJSON(
            `/api/storage/${facilityId}`
        );

        const facility = data.facility;
        const capacities = data.crop_capacities;

        if (
            Number(facility.mandal_id) !==
            Number(locationMandal.value)
        ) {
            throw new Error(
                "This facility belongs to a different mandal."
            );
        }

        facilityIdInput.value =
            facility.facility_id;

        document.getElementById("facility-name").value =
            facility.facility_name;

        document.getElementById("facility-type").value =
            facility.facility_type;

        facilityTotalInput.value =
            facility.total_capacity_tonnes;

        document.getElementById("facility-contact").value =
            facility.contact_number || "";

        document.getElementById("facility-address").value =
            facility.address || "";

        document.getElementById("facility-status").value =
            facility.status;

        cropCapacityRows.innerHTML = "";

        capacities.forEach(capacity => {
            addCropCapacityRow(capacity);
        });

        document.getElementById("storage-form-heading").textContent =
            "Manage Existing Storage";

        document.getElementById("save-storage-button").textContent =
            "Update Facility";

        document.getElementById("cancel-edit-button")
            .classList.remove("hidden");

        editingFacility = true;

        setStorageMessage(
            "You are editing " + facility.facility_name,
            "success"
        );

        updateCapacitySummary();

        document.getElementById("storage-form-panel")
            .scrollIntoView({ behavior: "smooth" });

    } catch (error) {
        alert(
            "Could not load facility: " + error.message
        );
    }
}


// -------------------------------------
// Refresh storage list
// -------------------------------------

document.getElementById("refresh-storage")
    .addEventListener("click", loadStorageFacilities);


// Load crop options before the user starts adding storage rows.

async function initializeStorage() {
    if (availableCrops.length === 0) {
        try {
            availableCrops = await fetchJSON("/api/crops");

        } catch (error) {
            console.error(
                "Could not load crops for storage:",
                error
            );
        }
    }

    updateCapacitySummary();
}

initializeStorage();


// =====================================
// REFRESH ANALYTICS
// =====================================

document.getElementById("refresh-analytics")
    .addEventListener("click", loadAnalytics);


// =====================================
// DASHBOARD STORAGE OVERVIEW
// =====================================

const ALERT_CRITICAL_PERCENT = 90;
const ALERT_WARNING_PERCENT = 80;

function getOccupancyLevel(percent) {
    if (percent >= ALERT_CRITICAL_PERCENT) return "critical";
    if (percent >= ALERT_WARNING_PERCENT) return "warning";
    return "normal";
}

function roundOne(number) {
    return Math.round(number * 10) / 10;
}

function setDashText(id, text) {
    document.getElementById(id).textContent = text;
}

function renderDashboardStorage(facilities, locationText) {
    let cold = 0;
    let totalCapacity = 0;
    let totalOccupied = 0;
    const flagged = [];

    facilities.forEach(facility => {
        const capacity = Number(facility.total_capacity_tonnes) || 0;
        const occupied = Number(facility.occupied_tonnes) || 0;

        totalCapacity += capacity;
        totalOccupied += occupied;

        if (facility.facility_type === "cold_storage") {
            cold += 1;
        }

        if (capacity > 0) {
            const percent = (occupied / capacity) * 100;
            const level = getOccupancyLevel(percent);

            if (level !== "normal") {
                flagged.push({
                    name: facility.facility_name,
                    percent: percent,
                    level: level
                });
            }
        }
    });

    setDashText("dash-storage-location", locationText);

    // Overview tiles
    setDashText("dash-total-storehouses", facilities.length);
    setDashText("dash-cold-storages", cold);
    setDashText("dash-total-capacity", formatNumber(totalCapacity));
    setDashText("dash-occupied-stock", formatNumber(totalOccupied));

    // Indicator bar
    const percent = totalCapacity > 0
        ? (totalOccupied / totalCapacity) * 100
        : 0;

    const level = getOccupancyLevel(percent);
    const shown = roundOne(percent);
    const barWidth = Math.min(Math.max(percent, 0), 100);

    const fill = document.getElementById("dash-indicator-fill");
    fill.style.width = barWidth + "%";
    fill.className = "indicator-fill level-" + level;

    setDashText("dash-indicator-percent", shown + "%");
    setDashText(
        "dash-available-text",
        "Available: " + roundOne(Math.max(100 - percent, 0)) + "%"
    );
    setDashText("dash-occupied-text", "Occupied: " + shown + "%");

    // Alerts
    document.querySelectorAll("#dash-alert-legend li").forEach(item => {
        item.classList.toggle(
            "current",
            facilities.length > 0 && item.dataset.level === level
        );
    });

    const list = document.getElementById("dash-alert-facilities");
    list.innerHTML = "";

    if (facilities.length === 0) {
        setDashText(
            "dash-alert-message",
            "No storage facilities registered for this location yet."
        );
        return;
    }

    if (flagged.length === 0) {
        setDashText(
            "dash-alert-message",
            "All facilities are below " + ALERT_WARNING_PERCENT + "% occupancy."
        );
        return;
    }

    setDashText(
        "dash-alert-message",
        flagged.length + " facility/facilities need attention:"
    );

    flagged
        .sort((a, b) => b.percent - a.percent)
        .forEach(item => {
            const li = document.createElement("li");
            li.className = "level-" + item.level;
            li.textContent =
                item.name + " - " + roundOne(item.percent) + "% occupied (" +
                (item.level === "critical" ? "Critical" : "Warning") + ")";
            list.appendChild(li);
        });
}

async function loadDashboardStorage() {
    const mandalSelect = document.getElementById("location-mandal");
    const mandalId = mandalSelect.value;

    const locationText = mandalId
        ? "Showing " + mandalSelect.selectedOptions[0].text + " mandal."
        : "Showing all locations.";

    try {
        const query = mandalId
            ? "?mandal_id=" + encodeURIComponent(mandalId)
            : "";

        const facilities = await fetchJSON("/api/storage" + query);

        renderDashboardStorage(facilities, locationText);

    } catch (error) {
        console.error("Dashboard storage error:", error);

        renderDashboardStorage([], locationText);
        setDashText(
            "dash-alert-message",
            "Could not load storage data: " + error.message
        );
    }
}

loadDashboardStorage();