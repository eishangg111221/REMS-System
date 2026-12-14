/* Dashboard summaries, the staff appointment views and sales reports. It reads shared shop records, manages filters and renders report charts. */

const operationKey = 'rems-demo-operations';
const shopKey = 'rems-demo-shop';
const scheduleName = 'Grooming & Pet Hotel';
const staffName = 'User Management';
const serviceTypes = ['Grooming', 'Pet Hotel Check-in'];
const bookingStatuses = ['Scheduled', 'Completed', 'Cancelled'];
const bookingFilterStatuses = ['Pending', 'Scheduled', 'Checked in', 'Completed', 'Rejected', 'Cancelled', 'Cancelled - No-show', 'Request expired'];
const staffRoles = ['Administrator', 'Manager', 'Staff'];
// The operation configuration lists each page’s columns, filters and form fields.
const sections = {
    Pets: {
        title: 'Pets',
        description: 'Find pet profiles, owners, and care notes.',
        noun: 'Pet',
        search: 'Search by pet, owner, or breed',
        filter: 'Species',
        seed: [['Charlie', 'Keith Heart', 'Dog'], ['Phoebe', 'Maria Angel', 'Dog']],
        fields: [
            { label: 'Pet name' },
            { label: 'Owner', options: () => records.Customers.map(([name]) => name), placeholder: 'Choose an owner' },
            { label: 'Species', suggestions: ['Dog', 'Cat', 'Bird', 'Rabbit', 'Other'] },
            { label: 'Breed', optional: true },
            { label: 'Care notes', type: 'textarea', optional: true }
        ]
    },
    [scheduleName]: {
        title: scheduleName,
        description: 'Schedule visits and track their status.',
        noun: 'Appointment',
        search: 'Search by pet, owner, or service',
        filter: 'Status',
        columns: ['Pet & owner', 'Service', 'Date & time', 'Status'],
        seed: [['Charlie', 'Grooming', '2026-11-23', '10:30'], ['Phoebe', 'Pet Hotel Check-in', '2026-11-23', '13:00']],
        fields: [
            { label: 'Pet name', suggestions: () => records.Pets.map(([name]) => name), placeholder: 'Type a registered pet name' },
            { label: 'Service', options: () => serviceTypes },
            { label: 'Date', type: 'date', initial: () => localDate() },
            { label: 'Time', type: 'time' },
            { label: 'Status', options: () => bookingStatuses }
        ]
    },
    Reports: {
        title: 'Sales Reports',
        description: 'Review product sales and service bookings for a selected period.',
        search: 'Search by reference, customer, product, or pet',
        columns: ['Transaction', 'Customer', 'Date', 'Sale details', 'Amount'],
        seed: []
    },
    [staffName]: {
        title: staffName,
        description: 'Manage your staff roster, contact details, and assigned roles.',
        noun: 'Staff Member',
        search: 'Search by name, email, or role',
        filter: 'Role',
        columns: ['Staff member', 'Role', 'Status'],
        seed: [['Administrator', 'Administrator']],
        fields: [
            { label: 'Staff name' },
            { label: 'Role', options: () => staffRoles },
            { label: 'Email', type: 'email', optional: true },
            { label: 'Status', options: () => ['Active', 'Inactive'] }
        ]
    },
    Customers: {
        seed: [['Keith Heart', ''], ['Maria Angel', ''], ['Elisha Mei', '']]
    }
};
let records = Object.fromEntries(Object.entries(sections).map(([name, config]) => [name, config.seed]));
records.Reports = [
    ['#TRX-1024', 'Keith Heart', '2026-11-23', 'Existing sale', 1250],
    ['#TRX-1023', 'Maria Angel', '2026-11-23', 'Existing sale', 850],
    ['#TRX-1022', 'Elisha Mei', '2026-11-22', 'Existing sale', 430]
];
try {
    records = { ...records, ...JSON.parse(localStorage.getItem(operationKey)) };
    const saved = JSON.parse(localStorage.getItem(shopKey));
    if (saved && Array.isArray(saved.products)) {
        products = saved.products;
        records = { ...records, ...saved.records };
    }
} catch {
    // Start with the sample records if browser storage cannot be read.
}



const pesos = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' });
const localDate = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });

// Hands a new product and record snapshot to the dashboard’s revision-checked save request.
async function storeShop(nextProducts, nextRecords) {
    await saveSharedShop(nextProducts, nextRecords);
}

// Updates one named record group while retaining the other shop records.
function storeRecords(name, entries) {
    return storeShop(products, { ...records, [name]: entries });
}

// Work with Manila calendar dates. UTC arithmetic keeps date-only values stable.
// Returns the first Manila calendar date for the chosen period. Weekly reporting starts on Monday.
function salesPeriodStart(period, today) {
    if (period === 'year') return today.slice(0, 4) + '-01-01';
    if (period === 'month') return today.slice(0, 7) + '-01';
    if (period !== 'week') return today;
    const monday = new Date(today + 'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    return monday.toISOString().slice(0, 10);
}

// Adds amounts in integer cents to avoid accumulating floating-point currency errors.
function salesRevenue(entries) {
    return entries.reduce((sum, entry) => sum + Math.round(Number(entry[4]) * 100), 0) / 100;
}

// Tests a sale date against optional start and end dates, including both boundaries.
function saleInRange(entry, from, to) {
    return (!from || entry[2] >= from) && (!to || entry[2] <= to);
}

const dashboardSalesPeriod = document.querySelector('#dashboard-sales-period');
const dashboardSalesProduct = document.querySelector('#dashboard-sales-product');
const dashboardSalesTotal = document.querySelector('#dashboard-sales-total');

// Updates the overview for the selected date range and product or service, showing revenue or booking count as appropriate.
function renderDashboardSales(today) {
    if (!dashboardSalesPeriod) return;
    const product = renderSalesPicker(dashboardSalesProduct);
    const service = selectedReportService(product);
    const start = salesPeriodStart(dashboardSalesPeriod.value, today);
    const entries = reportEntries(product).filter(entry => saleInRange(entry, start, today));
    dashboardSalesTotal.querySelector('strong').textContent = service ? entries.length : pesos(salesRevenue(entries));
    const dates = start === today ? formatDay(today) : formatDay(start) + ' – ' + formatDay(today);
    const count = service ? (entries.length === 1 ? 'booking' : 'bookings') : entries.length + (entries.length === 1 ? ' sale' : ' sales');
    dashboardSalesTotal.querySelector('small').textContent = dates + ' · ' + count;
    document.querySelector('#dashboard-sales-product-note').hidden = !product || Boolean(service);
}

// Calculates days to expiry from date-only values and returns products due within 30 days.
function nearExpiryProducts(inventory, today) {
    const dayMs = 86400000;
    const start = Date.parse(today + 'T00:00:00Z');
    return inventory.map(product => {
        const expiry = product[8]?.expiryDate;
        return { product, expiry, days: (Date.parse(expiry + 'T00:00:00Z') - start) / dayMs };
    }).filter(({ days }) => days >= 0 && days <= 30).sort((a, b) => a.days - b.days);
}

// Displays expiry dates and urgency indicators for the matching inventory records.
function renderNearExpiryRows(rows, entries) {
    rows.replaceChildren();
    if (!entries.length) {
        appendCell(rows.insertRow(), 'No products are expiring in the next 30 days.').colSpan = 5;
        return;
    }
    for (const { product, expiry, days } of entries) {
        const row = rows.insertRow();
        const thumbnail = retailNode('span', 'product-image');
        showRecordPhoto(thumbnail, product[5], product[4]);
        const name = retailNode('div', 'product-name');
        name.append(thumbnail, productLabel(product));
        appendCell(row, '').append(name);
        appendCell(row, product[1]);
        appendCell(row, formatDay(expiry));
        appendCell(row, days === 0 ? 'Today' : days + (days === 1 ? ' day' : ' days'));
        const [level, status] = days <= 7 ? ['critical', 'Critical'] : days <= 14 ? ['soon', 'Expiring Soon'] : ['monitor', 'Monitor'];
        appendCell(row, '').append(retailNode('span', 'expiry-status ' + level, status));
    }
}

const expirySummaryRows = document.querySelector('#near-expiry-rows');
document.querySelector('#view-near-expiry')?.addEventListener('click', () => {
    renderNearExpiryRows(document.querySelector('#all-near-expiry-rows'), nearExpiryProducts(products, localDate()));
    document.querySelector('#near-expiry-dialog').showModal();
});

// Staff-only calendar; all dates are Philippine calendar dates.
function staffCalendarBookings(date) {
    return (records[scheduleName] || []).filter(row => {
        if (!['Scheduled', 'Checked in', 'Completed'].includes(row[4])) return false;
        const checkout = row[8]?.checkoutDate;
        return row[2] === date || (row[1] === 'Pet Hotel Check-in' && checkout && row[2] < date && date <= checkout);
    }).sort((a, b) => (a[2] + a[3]).localeCompare(b[2] + b[3]));
}

// Classify calendar dates, not new reservations. Booking status remains unchanged.
function staffCalendarPhase(row, date) {
    if (row[1] !== 'Pet Hotel Check-in') return 'groom';
    if (row[2] === date) return 'in';
    if (row[8]?.checkoutDate === date) return 'out';
    return 'stay';
}

function renderStaffBookingCalendar(today) {
    const calendar = document.querySelector('#staff-booking-calendar');
    if (!calendar) return;
    const month = calendar.querySelector('#staff-calendar-month');
    const days = calendar.querySelector('#staff-calendar-days');
    if (!month.value) month.value = today.slice(0, 7);
    if (!calendar.dataset.selectedDate) calendar.dataset.selectedDate = today;
    const [year, number] = month.value.split('-').map(Number);
    if (!year || number < 1 || number > 12) return;
    const first = new Date(Date.UTC(year, number - 1, 1));
    const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
    if (!calendar.dataset.selectedDate.startsWith(month.value + '-')) {
        calendar.dataset.selectedDate = month.value === today.slice(0, 7) ? today : month.value + '-01';
    }
    const selected = calendar.dataset.selectedDate;
    month.onchange = () => renderStaffBookingCalendar(localDate());
    const shiftMonth = delta => {
        const target = new Date(Date.UTC(year, number - 1 + delta, 1));
        month.value = target.getUTCFullYear() + '-' + String(target.getUTCMonth() + 1).padStart(2, '0');
        renderStaffBookingCalendar(localDate());
    };
    calendar.querySelector('#staff-calendar-prev').onclick = () => shiftMonth(-1);
    calendar.querySelector('#staff-calendar-next').onclick = () => shiftMonth(1);
    calendar.querySelector('#staff-calendar-today').onclick = () => {
        const current = localDate();
        month.value = current.slice(0, 7);
        calendar.dataset.selectedDate = current;
        renderStaffBookingCalendar(current);
    };
    days.replaceChildren();
    for (let offset = 0; offset < first.getUTCDay() + count; offset += 7) {
        const week = days.insertRow();
        for (let weekday = 0; weekday < 7; weekday++) {
            const cell = week.insertCell();
            const day = offset + weekday - first.getUTCDay() + 1;
            if (day < 1 || day > count) { cell.classList.add('sc-empty'); continue; }
            const date = month.value + '-' + String(day).padStart(2, '0');
            const bookings = staffCalendarBookings(date);
            const button = retailNode('button', 'sc-day' + (date === today ? ' sc-is-today' : ''), '');
            button.append(retailNode('span', 'sc-day-number', String(day)));
            if (date === today) button.setAttribute('aria-current', 'date');
            const marks = retailNode('span', 'sc-day-marks');
            const phases = [
                ['groom', 'Grooming', 'Groom'],
                ['in', 'Hotel check-in', 'In'],
                ['stay', 'Reserved hotel stay', 'Stay'],
                ['out', 'Hotel check-out', 'Out']
            ];
            const descriptions = [];
            for (const [phase, description, shortLabel] of phases) {
                const total = bookings.filter(row => staffCalendarPhase(row, date) === phase).length;
                if (!total) continue;
                const mark = retailNode('span', 'sc-count sc-' + phase, total + ' ' + shortLabel);
                mark.title = total + ' ' + description;
                marks.append(mark);
                descriptions.push(total + ' ' + description);
            }
            button.append(marks);
            button.type = 'button';
            button.setAttribute('aria-pressed', String(date === selected));
            button.setAttribute('aria-label', formatDay(date) + ', ' + (descriptions.length ? descriptions.join(', ') : 'No scheduled events'));
            button.onclick = () => {
                calendar.dataset.selectedDate = date;
                renderStaffBookingCalendar(localDate());
                days.querySelector('[aria-pressed="true"]')?.focus();
            };
            cell.append(button);
            // Booking counts are inside the accessible date button.
        }
    }
    const matches = staffCalendarBookings(selected);
    calendar.querySelector('#staff-calendar-date').textContent = formatDay(selected);
    const arrivals = matches.filter(row => ['groom', 'in'].includes(staffCalendarPhase(row, selected))).length;
    const continuing = matches.filter(row => staffCalendarPhase(row, selected) === 'stay').length;
    const departures = matches.filter(row => staffCalendarPhase(row, selected) === 'out').length;
    const summaryParts = [];
    if (arrivals) summaryParts.push(arrivals + (arrivals === 1 ? ' appointment / arrival' : ' appointments / arrivals'));
    if (continuing) summaryParts.push(continuing + (continuing === 1 ? ' continuing reservation' : ' continuing reservations'));
    if (departures) summaryParts.push(departures + (departures === 1 ? ' checkout' : ' checkouts'));
    calendar.querySelector('#staff-calendar-summary').textContent = summaryParts.length ? summaryParts.join(' · ') : 'No confirmed appointments or stays for this date.';
    const list = calendar.querySelector('#staff-calendar-list');
    list.replaceChildren();
    if (!matches.length) list.append(retailNode('p', 'sc-empty-message', 'No appointments scheduled for this date.'));
    for (const row of matches) {
        const hotel = row[1] === 'Pet Hotel Check-in';
        const phase = staffCalendarPhase(row, selected);
        const label = phase === 'out' ? 'Hotel check-out' : phase === 'stay' ? 'Hotel stay (same reservation)' : phase === 'in' ? 'Hotel check-in' : row[1];
        const time = row[2] === selected ? ' at ' + row[3] : '';
        const detail = retailNode('div', 'sc-appointment ' + (hotel ? 'sc-hotel-card' : 'sc-groom-card'));
        const top = retailNode('div', 'sc-appointment-top');
        top.append(retailNode('strong', '', row[0]), retailNode('span', 'sc-status', row[4]));
        detail.append(top, retailNode('span', 'sc-service', label + time));
        if (hotel && row[8]?.checkoutDate) {
            detail.append(retailNode('span', 'sc-stay-range', 'Reservation: ' + formatDay(row[2]) + ' to ' + formatDay(row[8].checkoutDate)));
            if (phase === 'stay' || phase === 'out') detail.append(retailNode('small', 'sc-stay-note', 'Same booking reference — not a new reservation.'));
        }
        if (row[6]) detail.append(retailNode('small', 'sc-reference', row[6]));
        list.append(detail);
    }
}

// Refreshes overview metrics, inventory warnings and upcoming services from the current shop state.
function refreshDashboard() {
    const dashboard = document.querySelector('#dashboard');
    const low = products.filter(isLowStock).sort((a, b) => a[3] - b[3]);
    const warning = document.querySelector('#inventory-stock-warning');
    if (warning) {
        warning.hidden = low.length === 0;
        warning.textContent = low.length === 0 ? '' : 'Low-stock warning: ' + low.slice(0, 3).map(product =>
            product[0] + ' (' + product[3] + ' left, minimum ' + (product[8]?.minimumStock ?? 5) + ')').join(', ')
            + (low.length > 3 ? ' and ' + (low.length - 3) + ' more' : '') + '.';
    }
    const today = localDate();
    renderStaffBookingCalendar(today);
    renderDashboardSales(today);
    const totals = [products.length, low.length, records.Customers.length];
    dashboard.querySelectorAll('.dashboard-business .stat strong').forEach((item, index) => {
        item.textContent = totals[index];
    });
    document.querySelectorAll('#inventory .stat strong').forEach((item, index) => {
        item.textContent = [products.length, low.length, products.filter(product => product[3] === 0).length][index];
    });
    if (expirySummaryRows) renderNearExpiryRows(expirySummaryRows, nearExpiryProducts(products, today).slice(0, 3));
    const lowPanel = dashboard.querySelector('.low');
    lowPanel.querySelectorAll('.low-row').forEach(row => row.remove());
    low.slice(0, 3).forEach(([name, , , stock, icon, photo]) => {
        const row = document.createElement('div');
        row.className = 'low-row';
        const thumb = document.createElement('span');
        thumb.className = 'product-image';
        showRecordPhoto(thumb, photo, icon);
        const count = document.createElement('strong');
        count.textContent = stock + ' left';
        row.append(thumb, name, count);
        lowPanel.append(row);
    });
    if (!low.length) {
        const empty = document.createElement('p');
        empty.className = 'low-row';
        empty.textContent = 'No low-stock products.';
        lowPanel.append(empty);
    }
    const schedule = dashboard.querySelector('.schedule');
    if (!schedule) return;
    schedule.replaceChildren();
    const upcoming = records['Grooming & Pet Hotel'].filter(([, , date, , status]) => date >= today && (!status || status === 'Scheduled'))
        .sort((a, b) => (a[2] + a[3]).localeCompare(b[2] + b[3])).slice(0, 3);
    for (const [pet, service, date, time] of upcoming) {
        const row = document.createElement('div');
        for (const value of [pet, service, dateFormat.format(new Date(date + 'T12:00')), time]) {
            const text = document.createElement('span');
            text.textContent = value;
            if (row.children.length === 0) {
                text.classList.add('schedule-pet');
                const picture = document.createElement('span');
                picture.className = 'dashboard-pet-picture';
                picture.setAttribute('aria-hidden', 'true');
                showRecordPhoto(picture, records.Pets.find(([name]) => name === pet)?.[5], '🐾');
                text.prepend(picture);
            }
            row.append(text);
        }
        schedule.append(row);
    }
    if (!upcoming.length) {
        const empty = document.createElement('div');
        empty.textContent = 'No upcoming services.';
        schedule.append(empty);
    }
}



const operations = document.querySelector('#operations');
const operationForm = document.querySelector('#operations-form');
const operationDialog = document.querySelector('#operation-dialog');
const operationSearch = document.querySelector('#operation-search');
const operationFilter = document.querySelector('#operation-filter');
const operationAction = document.querySelector('#operation-action');
const exportSalesPdfButton = document.querySelector('#export-sales-pdf');
const operationMessage = document.querySelector('#operations-message');
const operationError = document.querySelector('#operation-error');
const reportPeriod = document.querySelector('#report-period');
const reportProduct = document.querySelector('#report-product');
const reportFrom = document.querySelector('#report-from');
const reportTo = document.querySelector('#report-to');
const operationPageSize = 6;
let activeOperation = '';
let operationPage = 1;
let editingRecord = -1;

const initialValue = field => field.initial?.() ?? (field.placeholder ? '' : field.options?.()[0] ?? '');
const formatDay = date => dateFormat.format(new Date(date + 'T12:00'));
const petOwner = name => records.Pets.find(([pet]) => pet === name)?.[1] || '';

// Reads a record status and supplies a default for older rows with no explicit status.
function operationStatus(entry) {
    return entry[activeOperation === scheduleName ? 4 : 3] || (activeOperation === scheduleName ? 'Scheduled' : 'Active');
}

// Extracts exact product labels from quantity-prefixed receipt descriptions used in older and current sales rows.
function saleProductNames(entry) {
    return String(entry[3] ?? '').split(/,\s+(?=\d+\s+×\s+)/)
        .filter(line => /^\d+\s+×\s+/.test(line))
        .map(line => line.replace(/^\d+\s+×\s+/, '').trim())
        .filter(Boolean);
}

// Checks whether a transaction includes the selected exact product label instead of relying on a partial search match.
function saleMatchesProduct(entry, product) {
    return !product || saleProductNames(entry).some(name => name.toLowerCase() === product);
}

// Interprets a service filter choice separately from an inventory product label.
function selectedReportService(value) {
    return serviceTypes.find(service => value === 'service:' + service);
}

// Returns matching product transactions or maps appointment rows into the service report’s display columns.
function reportEntries(selection) {
    const service = selectedReportService(selection);
    if (!service) return records.Reports.filter(entry => saleMatchesProduct(entry, selection));
    return (records[scheduleName] ?? []).filter(entry => entry[1] === service)
        .map(([pet, , date, time, status, , reference]) => [reference || '—', pet, date, time, status || 'Scheduled']);
}

const bookingReportColumns = ['Reference', 'Pet', 'Appointment date', 'Time', 'Status'];

// Builds the expandable Product list from current inventory and historical sales and updates the visible selection.
function renderSalesPicker(input) {
    const picker = input.closest('details');
    const items = picker.querySelector('.sales-picker-items');
    const names = new Map();
    for (const name of [...products.map(productLabel), ...records.Reports.flatMap(saleProductNames)]) {
        names.set(name.toLowerCase(), name);
    }
    const options = [...names].sort(([, left], [, right]) => left.localeCompare(right));
    if (options.length !== items.children.length ||
        options.some(([value, label], index) => items.children[index].dataset.salesChoice !== value ||
            items.children[index].textContent !== label)) {
        items.replaceChildren(...options.map(([value, label]) => {
            const choice = retailNode('button', '', label);
            choice.type = 'button';
            choice.dataset.salesChoice = value;
            return choice;
        }));
    }
    const selected = [...picker.querySelectorAll('[data-sales-choice]')]
        .find(choice => choice.dataset.salesChoice === input.value);
    if (!selected) input.value = '';
    document.getElementById(input.id + '-selection').textContent = selected?.textContent ?? 'All products';
    return input.value;
}

// Handles product or service choice, keyboard dismissal and clicks outside the nested picker.
function bindSalesPicker(input, onChange) {
    const picker = input.closest('details');
    const summary = picker.querySelector('summary');
    const productsGroup = picker.querySelector('.sales-picker-products');
    picker.addEventListener('click', event => {
        const choice = event.target.closest('[data-sales-choice]');
        if (!choice) return;
        input.value = choice.dataset.salesChoice;
        picker.open = false;
        summary.focus();
        onChange();
    });
    picker.addEventListener('toggle', () => {
        if (!picker.open) productsGroup.open = false;
    });
    picker.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !picker.open) return;
        event.preventDefault();
        picker.open = false;
        summary.focus();
    });
    document.addEventListener('click', event => {
        if (picker.open && !picker.contains(event.target)) picker.open = false;
    });
}

// Applies search, date and status filters while keeping original record indices for row actions.
function filteredOperations() {
    const query = operationSearch.value.trim().toLowerCase();
    const entries = activeOperation === 'Reports' ? reportEntries(reportProduct.value) : records[activeOperation];
    return entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => {
        if (admin.dataset.page === 'Booking' && !entry[7]) return false;
        const searchValues = activeOperation === scheduleName ? [...entry, petOwner(entry[0])] : activeOperation === 'Pets' ? entry.slice(0, 5) : entry;
        if (query && !searchValues.some(value => String(value ?? '').toLowerCase().includes(query))) return false;
        if (activeOperation === 'Reports') {
            return saleInRange(entry, reportFrom.value, reportTo.value);
        }
        if (!operationFilter.value) return true;
        const value = activeOperation === 'Pets' ? entry[2] : activeOperation === staffName ? entry[1] : operationStatus(entry);
        return value.toLowerCase() === operationFilter.value.toLowerCase();
    }).sort(({ entry: left, index: leftIndex }, { entry: right, index: rightIndex }) => {
        if (activeOperation === scheduleName && isStaff && admin.dataset.page === 'Booking') {
            const priority = row => ['Scheduled', 'Checked in'].includes(row[4]) ? 0 : row[4] === 'Pending' ? 1 : 2;
            const changedAt = row => Date.parse(row[8]?.createdAt || row[8]?.decidedAt || '') || 0;
            return priority(left) - priority(right) || changedAt(right) - changedAt(left) || rightIndex - leftIndex;
        }
        if (activeOperation === scheduleName) return Number(right[4] === 'Pending') - Number(left[4] === 'Pending') ||
            (left[2] + left[3]).localeCompare(right[2] + right[3]);
        if (activeOperation === 'Reports') return right[2].localeCompare(left[2]);
        return left[0].localeCompare(right[0]);
    });
}

// Updates the operation’s filter choices using species, booking statuses or staff roles as appropriate.
function renderOperationFilter() {
    const previous = operationFilter.value;
    const species = [...new Map(records.Pets.map(entry => [entry[2].toLowerCase(), entry[2]])).values()].sort();
    const options = activeOperation === 'Pets' ? species : activeOperation === staffName ? staffRoles : bookingFilterStatuses;
    operationFilter.replaceChildren(new Option('All ' + ({ Pets: 'species', [staffName]: 'roles' }[activeOperation] ?? 'statuses'), ''),
        ...options.map(value => new Option(value, value)));
    operationFilter.value = options.includes(previous) ? previous : '';
}

// Calculates the metrics for the active operation and uses booking counts for service reports.
function renderOperationStats(matches) {
    const all = admin.dataset.page === 'Booking' ? records[activeOperation].filter(entry => entry[7]) : records[activeOperation];
    const today = localDate();
    let stats;
    if (activeOperation === 'Pets') {
        stats = [['Registered pets', all.length], ['Pet owners', new Set(all.map(entry => entry[1])).size]];
    } else if (activeOperation === scheduleName) {
        const scheduled = all.filter(entry => operationStatus(entry) === 'Scheduled');
        stats = [['Scheduled today', scheduled.filter(entry => entry[2] === today).length],
            ['Upcoming', scheduled.filter(entry => entry[2] >= today).length],
            ['Completed', all.filter(entry => operationStatus(entry) === 'Completed').length]];
    } else if (activeOperation === 'Reports') {
        if (selectedReportService(reportProduct.value)) {
            const completed = matches.filter(({ entry }) => entry[4] === 'Completed').length;
            const scheduled = matches.filter(({ entry }) => entry[4] === 'Scheduled').length;
            stats = [['Bookings in view', matches.length], ['Scheduled', scheduled], ['Completed', completed]];
        } else {
            const revenue = salesRevenue(matches.map(({ entry }) => entry));
            stats = [['Sales in view', matches.length], ['Sales total', pesos(revenue)], ['Average sale', pesos(matches.length ? revenue / matches.length : 0)]];
        }
    } else {
        stats = [['Staff members', all.length], ['Active staff', all.filter(entry => operationStatus(entry) === 'Active').length]];
    }
    retail('#operation-stats').replaceChildren(...stats.map(([label, value]) => {
        const card = retailNode('article', 'operation-stat');
        card.append(retailNode('span', '', label), retailNode('strong', '', value));
        return card;
    }));
}

// Creates role-aware actions for each row, including approval, cancellation and checkout for staff bookings.
function operationActions(index) {
    const actions = retailNode('div', 'operation-actions');
    const booking = activeOperation === scheduleName ? records[scheduleName][index] : null;
    if (booking?.[7]) {
        actions.append(retailButton('View', () => openOperation('view', index), 'plain'));
        if (!isStaff) return actions;
        const add = (label, status) => actions.append(retailButton(label, () => updateBooking(booking[6], status), 'plain'));
        if (booking[4] === 'Pending') {
            add('Accept', 'Scheduled');
            add('Reject', 'Rejected');
        } else if (booking[4] === 'Scheduled') {
            if (Date.parse(booking[2] + 'T' + booking[3] + ':00+08:00') > Date.now()) {
                actions.append(retailButton('Reschedule', () => openStaffReschedule(booking), 'plain'));
            }
            add('Cancel', 'Cancelled');
        } else if (booking[4] === 'Checked in') {
            add('Check out', 'Completed');
            add('Cancel', 'Cancelled');
        }
        return actions;
    }
    actions.append(retailButton('View', () => openOperation('view', index), 'plain'));
    if (isStaff ? activeOperation === 'Pets' : activeOperation !== 'Pets') {
        actions.append(retailButton('Edit', () => openOperation('edit', index), 'plain'));
    }
    return actions;
}

let bookingUpdating = false;
// Reuse server-side customer rescheduling validation and the same booking reference.
function openStaffReschedule(booking) {
    if (bookingUpdating || document.getElementById('staff-reschedule-dialog')) return;
    const [pet, service, oldDate, oldTime, , , id, , meta] = booking;
    const hotel = service === 'Pet Hotel Check-in';
    const dialog = retailNode('dialog', '');
    dialog.id = 'staff-reschedule-dialog';
    dialog.style.cssText = 'width:min(440px,90vw);padding:24px;border:1px solid #ddd;border-radius:12px;';
    const title = retailNode('h2', '', 'Reschedule appointment');
    title.id = 'staff-reschedule-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const form = retailNode('form', '');
    form.style.cssText = 'display:grid;gap:12px';
    function field(label, control) {
        const wrapper = retailNode('label', '', label);
        wrapper.style.cssText = 'display:grid;gap:6px';
        wrapper.append(control); form.append(wrapper);
    }
    const date = retailNode('input'); date.type = 'date'; date.required = true; date.value = oldDate;
    date.min = localDate(); field('New appointment date', date);
    const time = retailNode('select'); time.required = true;
    for (const slot of ['09:00', '10:00', '11:00', '13:00', '14:00']) {
        const option = retailNode('option', '', slot); option.value = slot; time.append(option);
    }
    time.value = oldTime; field('New time (Philippine time)', time);
    const checkout = retailNode('input'); checkout.type = 'date';
    if (hotel) { checkout.required = true; checkout.value = meta?.checkoutDate || ''; field('New check-out date', checkout); }
    const feedback = retailNode('p', '', 'The original booking stays confirmed if the new schedule is unavailable.');
    feedback.setAttribute('role', 'status');
    const save = retailNode('button', 'primary', 'Confirm reschedule'); save.type = 'submit';
    const cancel = retailButton('Keep current booking', () => dialog.close(), 'plain'); cancel.type = 'button';
    form.append(feedback, save, cancel);
    dialog.append(title, retailNode('p', '', pet + ' - ' + service + ' - ' + id), form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('cancel', event => { if (bookingUpdating) event.preventDefault(); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (bookingUpdating) return;
        bookingUpdating = true; save.disabled = true; cancel.disabled = true;
        try {
            const result = await shopRequest('customer_booking_status', { id, status: 'Reschedule', booking: JSON.stringify({ date: date.value, time: time.value, checkoutDate: hotel ? checkout.value : '', expectedDate: oldDate, expectedTime: oldTime, expectedCheckout: meta?.checkoutDate || '' }) });
            acceptShop(result); dialog.close(); refreshDashboard();
            if (activeOperation === scheduleName && [scheduleName, 'Booking'].includes(admin.dataset.page)) { renderOperation(); operationMessage.textContent = result.notice; }
        } catch (error) { feedback.textContent = error.message; }
        finally { bookingUpdating = false; save.disabled = false; cancel.disabled = false; }
    });
    dialog.showModal();
}
// Reuse server-side customer rescheduling validation and the same booking reference.
function openStaffReschedule(booking) {
    if (bookingUpdating || document.getElementById('staff-reschedule-dialog')) return;
    const [pet, service, oldDate, oldTime, , , id, , meta] = booking;
    const hotel = service === 'Pet Hotel Check-in';
    const dialog = retailNode('dialog', '');
    dialog.id = 'staff-reschedule-dialog';
    dialog.style.cssText = 'width:min(440px,90vw);padding:24px;border:1px solid #ddd;border-radius:12px;';
    const title = retailNode('h2', '', 'Reschedule appointment');
    title.id = 'staff-reschedule-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const form = retailNode('form', '');
    form.style.cssText = 'display:grid;gap:12px';
    function field(label, control) {
        const wrapper = retailNode('label', '', label);
        wrapper.style.cssText = 'display:grid;gap:6px';
        wrapper.append(control); form.append(wrapper);
    }
    const date = retailNode('input'); date.type = 'date'; date.required = true; date.value = oldDate;
    date.min = localDate(); field('New appointment date', date);
    const time = retailNode('select'); time.required = true;
    for (const slot of ['09:00', '10:00', '11:00', '13:00', '14:00']) {
        const option = retailNode('option', '', slot); option.value = slot; time.append(option);
    }
    time.value = oldTime; field('New time (Philippine time)', time);
    const checkout = retailNode('input'); checkout.type = 'date';
    if (hotel) { checkout.required = true; checkout.value = meta?.checkoutDate || ''; field('New check-out date', checkout); }
    const feedback = retailNode('p', '', 'The original booking stays confirmed if the new schedule is unavailable.');
    feedback.setAttribute('role', 'status');
    const save = retailNode('button', 'primary', 'Confirm reschedule'); save.type = 'submit';
    const cancel = retailButton('Keep current booking', () => dialog.close(), 'plain'); cancel.type = 'button';
    form.append(feedback, save, cancel);
    dialog.append(title, retailNode('p', '', pet + ' - ' + service + ' - ' + id), form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('cancel', event => { if (bookingUpdating) event.preventDefault(); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (bookingUpdating) return;
        bookingUpdating = true; save.disabled = true; cancel.disabled = true;
        try {
            const result = await shopRequest('customer_booking_status', { id, status: 'Reschedule', booking: JSON.stringify({ date: date.value, time: time.value, checkoutDate: hotel ? checkout.value : '', expectedDate: oldDate, expectedTime: oldTime, expectedCheckout: meta?.checkoutDate || '' }) });
            acceptShop(result); dialog.close(); refreshDashboard();
            if (activeOperation === scheduleName && [scheduleName, 'Booking'].includes(admin.dataset.page)) { renderOperation(); operationMessage.textContent = result.notice; }
        } catch (error) { feedback.textContent = error.message; }
        finally { bookingUpdating = false; save.disabled = false; cancel.disabled = false; }
    });
    dialog.showModal();
}
// Saves a staff appointment action, reports any conflict and refreshes the booking and schedule views.
async function updateBooking(id, status) {
    if (bookingUpdating) return;
    if (status === 'Cancelled' && !window.confirm('Cancel this appointment?')) return;
    bookingUpdating = true;
    try {
        const result = await shopRequest('customer_booking_status', { id, status });
        acceptShop(result);
        if (operationDialog.open && ['Checked in', 'Completed'].includes(status)) operationDialog.close();
        refreshDashboard();
        if (activeOperation === scheduleName && [scheduleName, 'Booking'].includes(admin.dataset.page)) {
            renderOperation();
            operationMessage.textContent = result.notice;
        }
    } catch (error) {
        if (operationDialog.open && ['Checked in', 'Completed'].includes(status)) operationError.textContent = error.message;
        else operationMessage.textContent = error.message;
    } finally {
        bookingUpdating = false;
    }
}

// Displays the pet roster with its photo or fallback icon, owner and permitted row actions.
function renderPetCards(entries) {
    const cards = retail('#operations-cards');
    cards.replaceChildren();
    for (const { entry: [name, owner, species, breed, , photo], index } of entries) {
        const card = retailNode('article', 'pet-card');
        const header = retailNode('div', 'pet-card-header');
        const icon = retailNode('span', 'pet-icon', { dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦' }[species.toLowerCase()] ?? '🐾');
        icon.setAttribute('aria-hidden', 'true');
        showRecordPhoto(icon, photo, icon.textContent);
        const identity = retailNode('div');
        identity.append(retailNode('h2', '', name), retailNode('p', '', breed ? species + ' · ' + breed : species));
        header.append(icon, identity);
        const ownerLine = retailNode('p', 'pet-owner');
        ownerLine.append(retailNode('span', '', 'Owner'), retailNode('strong', '', owner));
        card.append(header, ownerLine, operationActions(index));
        cards.append(card);
    }
}

// Renders the appropriate record or report columns and attaches receipt downloads where available.
function renderOperationTable(entries, config) {
    const head = retail('#operations-head');
    const rows = retail('#operations-rows');
    head.replaceChildren();
    rows.replaceChildren();
    const headers = head.insertRow();
    const isReport = activeOperation === 'Reports';
    const bookingReport = isReport && selectedReportService(reportProduct.value);
    const columns = bookingReport ? bookingReportColumns : config.columns;
    for (const label of isReport ? columns : [...columns, 'Actions']) {
        const column = retailNode('th', '', label);
        column.scope = 'col';
        headers.append(column);
    }
    for (const { entry, index } of entries) {
        const row = rows.insertRow();
        if (isReport) {
            const [id, customer, date, details, total] = entry;
            const receiptCell = appendCell(row, id, 'operation-identity');
            if (saleReceiptIds.has(id)) {
                const download = retailButton('Download receipt', () => downloadSaleReceipt(id, download), 'link');
                receiptCell.append(retailNode('br'), download);
            }
            [customer, formatDay(date), details, bookingReport ? total : pesos(total)].forEach(value => appendCell(row, value));
            continue;
        }
        const identity = appendCell(row, '', 'operation-identity');
        identity.append(retailNode('strong', '', entry[0]));
        const secondary = activeOperation === scheduleName ? petOwner(entry[0]) : entry[2];
        if (secondary) identity.append(retailNode('small', '', secondary));
        appendCell(row, entry[1]);
        if (activeOperation === scheduleName) {
            const date = appendCell(row, formatDay(entry[2]), 'operation-identity');
            date.append(retailNode('small', '', entry[3]));
        }
        const status = operationStatus(entry);
        appendCell(row, '').append(retailNode('span', 'operation-badge ' + status.toLowerCase(), status));
        appendCell(row, '').append(operationActions(index));
    }
}

// Trend grouping is separate from the date range. Yearly grouping uses calendar years.
let salesGroup = 'day';
const salesChartLabels = { day: 'days', week: 'weeks', month: 'months', year: 'years' };
const salesAxisDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const salesAxisMonth = new Intl.DateTimeFormat('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const salesAxisMoney = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 });
const utcSaleDate = date => new Date(date + 'T00:00:00Z');

// Groups a sale or appointment date under the beginning of its day, week, month or year.
function trendBucket(date, group) {
    return group === 'day' ? date : salesPeriodStart(group, date);
}

// Moves between chart periods using calendar arithmetic to handle variable-length months and years.
function shiftTrendBucket(date, group, count) {
    const shifted = utcSaleDate(date);
    if (group === 'year') shifted.setUTCFullYear(shifted.getUTCFullYear() + count);
    else if (group === 'month') shifted.setUTCMonth(shifted.getUTCMonth() + count);
    else shifted.setUTCDate(shifted.getUTCDate() + count * (group === 'week' ? 7 : 1));
    return shifted.toISOString().slice(0, 10);
}

// Aggregates matching rows per chart period and fills missing periods with zero inside the visible range.
function salesTrendSeries(entries, group, from, to, countBookings = false) {
    const count = group === 'day' ? 14 : 12;
    const lastDate = to || entries.reduce((latest, entry) => entry[2] > latest ? entry[2] : latest, '') || localDate();
    if (from && from > lastDate) return [];
    const last = trendBucket(lastDate, group);
    const earliest = group === 'year' ? entries.reduce((oldest, entry) => entry[2] < oldest ? entry[2] : oldest, lastDate) : '';
    const first = from || earliest ? trendBucket(from || earliest, group) : '';
    const totals = new Map();
    for (const entry of entries) {
        const key = trendBucket(entry[2], group);
        totals.set(key, (totals.get(key) ?? 0) + (countBookings ? 100 : Math.round(Number(entry[4]) * 100)));
    }
    return Array.from({ length: count }, (_, index) => shiftTrendBucket(last, group, index + 1 - count))
        .filter(date => date >= first)
        .map(date => ({ date, amount: (totals.get(date) ?? 0) / 100 }));
}

// Creates an SVG chart element in the correct namespace with optional text and attributes.
function chartElement(tag, attributes, value) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, setting] of Object.entries(attributes)) element.setAttribute(name, setting);
    if (value !== undefined) element.textContent = value;
    return element;
}

// Draws the chart axes, line and accessible points using peso amounts for sales or counts for appointments.
function renderSalesTrend(matches) {
    const entries = matches.map(({ entry }) => entry);
    const bookingReport = Boolean(selectedReportService(reportProduct.value));
    const series = salesTrendSeries(entries, salesGroup, reportFrom.value, reportTo.value, bookingReport);
    const chart = retail('#sales-chart');
    const detail = retail('#sales-chart-point');
    const range = retail('#sales-chart-range');
    retail('#report-trend-title').textContent = bookingReport ? 'Booking trend' : 'Sales trend';
    detail.textContent = '';
    const limit = salesGroup === 'day' ? 14 : 12;
    range.textContent = salesGroup === 'year' ? (bookingReport ? 'Bookings' : 'Sales') + ' by calendar year, up to the latest ' + limit + ' years.' :
        'Latest ' + limit + ' ' + salesChartLabels[salesGroup] + ' in the selected date range.';
    if (!series.length || !entries.length) {
        chart.replaceChildren(retailNode('p', 'sales-trend-empty', bookingReport ? 'No bookings in this view.' : 'No sales in this view.'));
        return;
    }

    const peak = Math.max(1, ...series.map(point => point.amount));
    const power = 10 ** Math.floor(Math.log10(peak));
    const ceiling = bookingReport ? Math.ceil(peak / 4) * 4 : Math.ceil(peak / power * 2) * power / 2;
    const width = 680;
    const height = 235;
    const left = 62;
    const right = 652;
    const top = 18;
    const bottom = 190;
    const x = index => series.length === 1 ? (left + right) / 2 : left + (right - left) * index / (series.length - 1);
    const y = amount => bottom - (bottom - top) * Math.max(0, amount) / ceiling;
    const svg = chartElement('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'group', 'aria-label': (bookingReport ? 'Bookings by ' : 'Sales by ') + salesGroup });
    for (let tick = 0; tick <= 4; tick++) {
        const amount = ceiling * tick / 4;
        const position = y(amount);
        svg.append(chartElement('line', { x1: left, x2: right, y1: position, y2: position, class: 'sales-gridline' }),
            chartElement('text', { x: left - 8, y: position + 4, 'text-anchor': 'end' }, bookingReport ? amount : salesAxisMoney.format(amount)));
    }
    const points = series.map(({ amount }, index) => x(index) + ',' + y(amount)).join(' ');
    svg.append(chartElement('polyline', { points, class: 'sales-chart-line' }));
    const labelStep = Math.max(1, Math.ceil((series.length - 1) / 5));
    series.forEach(({ date, amount }, index) => {
        const dateLabel = salesGroup === 'year' ? date.slice(0, 4) :
            salesGroup === 'month' ? salesAxisMonth.format(utcSaleDate(date)) : salesAxisDate.format(utcSaleDate(date));
        if (index === 0 || index === series.length - 1 || (index % labelStep === 0 && index < series.length - 1 - labelStep / 2)) {
            svg.append(chartElement('text', { x: x(index), y: bottom + 25, 'text-anchor': 'middle' }, dateLabel));
        }
        const periodLabel = salesGroup === 'year' ? dateLabel : (salesGroup === 'week' ? 'Week of ' : '') + formatDay(date);
        const label = periodLabel + ' · ' + (bookingReport ? amount + (amount === 1 ? ' booking' : ' bookings') : pesos(amount));
        const marker = chartElement('circle', { cx: x(index), cy: y(amount), r: 5, tabindex: 0, 'aria-label': label, class: 'sales-chart-marker' });
        marker.append(chartElement('title', {}, label));
        for (const event of ['focus', 'pointerenter', 'click']) marker.addEventListener(event, () => { detail.textContent = label; });
        svg.append(marker);
    });
    chart.replaceChildren(svg);
}

document.querySelectorAll('[data-sales-group]').forEach(button => {
    button.addEventListener('click', () => {
        salesGroup = button.dataset.salesGroup;
        for (const option of button.parentElement.children) option.setAttribute('aria-pressed', option === button);
        renderSalesTrend(filteredOperations());
    });
});

// Refreshes the operation view from filtered results, including pagination, metrics, exports and the trend chart.
function renderOperation() {
    const config = sections[activeOperation];
    if (activeOperation === 'Reports') renderSalesPicker(reportProduct);
    retail('#report-product-note').hidden = activeOperation !== 'Reports' || !reportProduct.value ||
        Boolean(selectedReportService(reportProduct.value));
    const results = filteredOperations();
    const totalPages = Math.max(1, Math.ceil(results.length / operationPageSize));
    operationPage = Math.min(operationPage, totalPages);
    const start = (operationPage - 1) * operationPageSize;
    const pageEntries = results.slice(start, start + operationPageSize);
    const cards = retail('#operations-cards');
    const table = retail('#operations-table');
    cards.hidden = Boolean(pageEntries.length && activeOperation !== 'Pets');
    table.hidden = !pageEntries.length || activeOperation === 'Pets';
    if (!pageEntries.length) {
        const hasRecords = activeOperation === 'Reports' ? reportEntries(reportProduct.value).length > 0 :
            records[activeOperation].some(entry => admin.dataset.page !== 'Booking' || entry[7]);
        cards.replaceChildren(retailNode('p', 'operation-empty', hasRecords ? 'No records match these filters.' : 'No records yet.'));
    } else if (activeOperation === 'Pets') renderPetCards(pageEntries);
    else renderOperationTable(pageEntries, config);
    renderOperationStats(results);
    if (activeOperation === 'Reports') renderSalesTrend(results);
    const invalidDates = activeOperation === 'Reports' && reportFrom.value && reportTo.value && reportFrom.value > reportTo.value;
    reportTo.setCustomValidity(invalidDates ? 'Choose an end date on or after the start date.' : '');
    if (activeOperation === 'Reports') {
        operationAction.disabled = !results.length || invalidDates;
        exportSalesPdfButton.disabled = operationAction.disabled;
    }
    const count = retail('#operation-count');
    count.textContent = invalidDates ? 'Choose an end date on or after the start date.' : results.length
        ? 'Showing ' + (start + 1) + '–' + Math.min(start + operationPageSize, results.length) + ' of ' + results.length
        : 'Showing 0 records';
    retail('#operation-pages').hidden = totalPages === 1;
    retailPages('#operation-pages', operationPage, totalPages, next => {
        operationPage = next;
        renderOperation();
    });
    retail('#operation-reset').hidden = !(operationSearch.value || operationFilter.value || reportProduct.value || reportFrom.value || reportTo.value);
}

let petPhoto = '';
let pendingPetPhoto;

// Builds the pet photo preview and editing control for the staff record form.
function petPhotoField(photo, view) {
    const block = retailNode('div', 'operation-wide pet-photo-field');
    petPhoto = photo;
    pendingPetPhoto = undefined;
    const preview = retailNode('span', 'pet-photo-preview');
    const remove = retailButton('Remove picture', () => {
        pendingPetPhoto = undefined;
        petPhoto = '';
        input.value = '';
        operationError.textContent = '';
        updatePreview();
    }, 'link');
    const updatePreview = () => {
        showRecordPhoto(preview, petPhoto, '');
        preview.hidden = !petPhoto;
        remove.hidden = view || !petPhoto;
    };
    const input = retailNode('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif';
    input.addEventListener('change', async () => {
        if (!input.files[0]) return;
        operationError.textContent = '';
        const loading = prepareRecordPhoto(input.files[0]);
        pendingPetPhoto = loading;
        try {
            const picture = await loading;
            if (pendingPetPhoto !== loading || !operationDialog.open) return;
            petPhoto = picture;
            updatePreview();
        } catch (error) {
            if (pendingPetPhoto !== loading || !operationDialog.open) return;
            input.value = '';
            operationError.textContent = error instanceof DOMException ? 'This picture could not be opened.' : error.message;
        } finally {
            if (pendingPetPhoto === loading) pendingPetPhoto = undefined;
        }
    });
    if (!view) {
        const label = retailNode('label', '', 'Pet picture (optional)');
        label.append(input);
        block.append(label);
    }
    block.append(preview, remove);
    updatePreview();
    return block;
}

// Fills the shared operation dialog and selects role-appropriate view, edit or appointment attendance controls.
function openOperation(mode, index = -1) {
    const config = sections[activeOperation];
    const entry = records[activeOperation][index];
    if (mode !== 'view' && (isStaff ? activeOperation !== 'Pets' : activeOperation === 'Pets')) return;
    const view = mode === 'view';
    editingRecord = index;
    retail('#operation-dialog-title').textContent = { view: 'View ', edit: 'Edit ', add: 'Add ' }[mode] + config.noun;
    operationError.textContent = '';
    const fields = config.fields.map((field, position) => {
        const wrapper = retailNode('label', field.type === 'textarea' ? 'operation-wide' : '', field.label + (field.optional ? ' (optional)' : ''));
        const value = entry?.[position] ?? (entry && field.optional ? '' : initialValue(field));
        const control = document.createElement(field.options ? 'select' : field.type === 'textarea' ? 'textarea' : 'input');
        control.name = 'operation-' + position;
        control.disabled = view;
        control.required = !field.optional;
        if (field.options) {
            const options = field.options();
            if (field.placeholder) control.add(new Option(field.placeholder, ''));
            for (const item of options) control.add(new Option(item, item));
            if (value && !options.includes(value)) control.add(new Option(value, value));
        } else if (field.type === 'textarea') {
            control.rows = 3;
            control.maxLength = 500;
        } else {
            control.type = field.type ?? 'text';
            if (control.type === 'text') control.maxLength = 100;
        }
        if (!field.options && field.placeholder) control.placeholder = field.placeholder;
        control.value = value;
        wrapper.append(control);
        if (field.suggestions) {
            const list = retailNode('datalist');
            list.id = 'operation-suggestions-' + position;
            const suggestions = typeof field.suggestions === 'function' ? field.suggestions() : field.suggestions;
            list.append(...suggestions.map(item => new Option(item, item)));
            control.setAttribute('list', list.id);
            wrapper.append(list);
        }
        return wrapper;
    });
    if (activeOperation === 'Pets') fields.push(petPhotoField(entry?.[5] ?? '', view));
    retail('#operation-fields').replaceChildren(...fields);
    retail('#save-operation').hidden = view;
    retail('#save-operation').textContent = 'Save';
    retail('#remove-operation').textContent = 'Remove';
    retail('#remove-operation').hidden = mode !== 'edit';
    const attendance = retail('#appointment-attendance');
    attendance.hidden = !(view && isStaff && activeOperation === scheduleName && entry?.[7] &&
        ['Scheduled', 'Checked in'].includes(entry[4]));
    if (!attendance.hidden) {
        const checkingOut = entry[4] === 'Checked in';
        attendance.textContent = checkingOut ? 'Check out' : 'Check in';
        attendance.onclick = () => updateBooking(entry[6], checkingOut ? 'Completed' : 'Checked in');
    }
    operationDialog.showModal();
}

// Read the configured fields and turn the validated form into a staff proposal or an authorized save.
operationForm.addEventListener('submit', async event => {
    event.preventDefault();
    const config = sections[activeOperation];
    const data = new FormData(operationForm);
    const values = config.fields.map((_, index) => String(data.get('operation-' + index) ?? '').trim());
    if (config.fields.some((field, index) => !field.optional && !values[index])) {
        operationError.textContent = 'Complete the required fields.';
        return;
    }
    const entries = records[activeOperation];
    const existing = entries[editingRecord];
    if (activeOperation === 'Pets' && entries.some(([name], index) => index !== editingRecord && name.toLowerCase() === values[0].toLowerCase())) {
        operationError.textContent = 'Use a distinct pet name so appointments can identify the correct pet.';
        return;
    }
    if (activeOperation === 'Pets') {
        if (pendingPetPhoto) {
            operationError.textContent = 'Wait for the picture preview before saving.';
            return;
        }
        if (!records.Customers.some(([name]) => name === values[1]) && existing?.[1] !== values[1]) {
            operationError.textContent = 'Choose a registered owner.';
            return;
        }
        values.push(petPhoto);
        if (existing?.length > 6) values.push(...existing.slice(6));
    }
    if (activeOperation === scheduleName) {
        const pet = records.Pets.find(([name]) => name.toLowerCase() === values[0].toLowerCase());
        if (!pet) {
            operationError.textContent = 'Type the name of a registered pet or choose one from the suggestions.';
            return;
        }
        values[0] = pet[0];
        const changedSlot = !existing || existing[2] !== values[2] || existing[3] !== values[3];
        const manilaTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
        if (changedSlot && values[4] === 'Scheduled' && (values[2] + values[3]) < (localDate() + manilaTime)) {
            operationError.textContent = 'Choose a date and time that has not already passed.';
            return;
        }
    }
    if (activeOperation === staffName && values[2] && entries.some((entry, index) =>
        index !== editingRecord && entry[2]?.toLowerCase() === values[2].toLowerCase())) {
        operationError.textContent = 'That email is already assigned to a staff member.';
        return;
    }
    if (activeOperation === scheduleName && values[4] !== 'Cancelled' && entries.some((entry, index) =>
        index !== editingRecord && !['Cancelled', 'Rejected', 'Request expired', 'Cancelled - No-show'].includes(entry[4]) &&
        entry[0] === values[0] && entry[2] === values[2] && entry[3] === values[3])) {
        operationError.textContent = 'This pet already has an appointment at that date and time.';
        return;
    }
    if (isStaff && activeOperation !== 'Pets') return;
    if (activeOperation === scheduleName) values.push(...(existing?.slice(5) ?? []));
    const next = [...entries];
    if (editingRecord < 0) next.unshift(values);
    else next[editingRecord] = values;
    const nextRecords = { ...records, [activeOperation]: next };
    if (activeOperation === 'Pets' && existing && values[0] !== existing[0]) {
        nextRecords[scheduleName] = records[scheduleName].map(entry => entry[0] === existing[0] ? [values[0], ...entry.slice(1)] : entry);
    }
    try {
        if (isStaff) await saveStaffRecord(existing ? 'pet_edit' : 'pet_add', { before: existing, entry: values });
        else await storeShop(products, nextRecords);
    } catch (error) {
        operationError.textContent = error.message;
        return;
    }
    operationDialog.close();
    renderOperationFilter();
    renderOperation();
    refreshDashboard();
    operationMessage.textContent = config.noun + ' saved.';
});


document.querySelector('#remove-operation').addEventListener('click', async () => {
    const entries = records[activeOperation];
    const entry = entries[editingRecord];
    if (!entry) return;
    if (activeOperation === 'Pets' && records[scheduleName].some(([pet]) => pet === entry[0])) {
        operationError.textContent = 'This pet has linked appointments. Remove those appointments before removing the pet.';
        return;
    }
    if (isStaff && activeOperation !== 'Pets') return;
    if (!window.confirm('Remove ' + entry[0] + ' from ' + sections[activeOperation].title + '?')) return;
    try {
        if (isStaff) await saveStaffRecord('pet_remove', { before: entry });
        else await storeRecords(activeOperation, entries.filter((_, index) => index !== editingRecord));
    } catch (error) {
        operationError.textContent = error.message;
        return;
    }
    operationDialog.close();
    renderOperationFilter();
    renderOperation();
    refreshDashboard();
    operationMessage.textContent = sections[activeOperation].noun + ' removed.';
});


 // Load official logo
async function getRemsReportLogo() {

    const image = new Image();

    await new Promise((resolve, reject) => {

        image.onload = resolve;

        image.onerror = () => reject(
            new Error('Cannot load the REMS logo.')
        );

        image.src = 'assets/rems-logo.png';
    });

    const scale = Math.min(
        1,
        960 / image.naturalWidth
    );

    const canvas = document.createElement('canvas');

    canvas.width = Math.max(
        1,
        Math.round(image.naturalWidth * scale)
    );

    canvas.height = Math.max(
        1,
        Math.round(image.naturalHeight * scale)
    );

    const ctx = canvas.getContext('2d');

    if (!ctx) {
        throw new Error('Could not prepare the logo.');
    }

    ctx.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height
    );

    return {
        dataUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height
    };
}

// Fit logo without stretching
function fitRemsReportLogo(logo, maxWidth, maxHeight) {

    const scale = Math.min(
        maxWidth / logo.width,
        maxHeight / logo.height
    );

    return {
        width: logo.width * scale,
        height: logo.height * scale
    };
}

// Export Excel
async function exportSales() {

    if (
        activeOperation !== 'Reports' ||
        operationAction.disabled ||
        isStaff
    ) return;

    if (typeof ExcelJS === 'undefined') {

        operationMessage.textContent =
            'Excel library could not be loaded.';

        return;
    }

    const entries = filteredOperations()
        .map(({ entry }) => entry);

    if (!entries.length) {

        operationMessage.textContent =
            'No records to export.';

        return;
    }

    const bookingReport = Boolean(
        selectedReportService(reportProduct.value)
    );

    const columns = bookingReport
        ? bookingReportColumns
        : sections.Reports.columns;

    const title = bookingReport
        ? 'Service Booking Report'
        : 'Sales Report';

    // Report filters
    const selectedProductLabel =
        retail('#report-product-selection').textContent;

    const selectedProductValue = reportProduct.value;
    const selectedFrom = reportFrom.value;
    const selectedTo = reportTo.value;
    const selectedSearch = operationSearch.value.trim();
    const reportDate = localDate();

    const generatedBy =
        admin.dataset.username || 'Admin';

    const generatedAt =
        new Intl.DateTimeFormat('en-PH', {
            dateStyle: 'long',
            timeStyle: 'medium',
            timeZone: 'Asia/Manila'
        }).format(new Date());

    operationAction.disabled = true;

    operationMessage.textContent =
        'Generating Excel report...';

    try {

        // Workbook
        const workbook = new ExcelJS.Workbook();

        workbook.creator = generatedBy;
        workbook.created = new Date();

        const sheet = workbook.addWorksheet(
            bookingReport ? 'Bookings' : 'Sales'
        );

        sheet.views = [{
            state: 'frozen',
            ySplit: 8,
            showGridLines: false
        }];

        // Column widths
        sheet.columns = [
            { width: 23 },
            { width: 28 },
            { width: 18 },
            { width: 55 },
            { width: 22 }
        ];

        // Theme
        const brown = 'FFB84B29';
        const cream = 'FFFFF3E8';
        const dark = 'FF493328';

        // Official REMS logo
        const reportLogo = await getRemsReportLogo();

        const logoSize = fitRemsReportLogo(
            reportLogo,
            148,
            72
        );

        const logoId = workbook.addImage({
            base64: reportLogo.dataUrl,
            extension: 'png'
        });

        sheet.addImage(logoId, {
            tl: { col: 0.05, row: 0.18 },
            ext: logoSize
        });

        // Business header
        sheet.mergeCells('B1:E2');

        sheet.getCell('B1').value =
            'REM’S PET SUPPLIES & ACCESSORIES SHOP';

        sheet.getCell('B1').font = {
            name: 'Calibri',
            size: 20,
            bold: true,
            color: { argb: brown }
        };

        sheet.getCell('B1').alignment = {
            horizontal: 'center',
            vertical: 'middle',
            wrapText: true
        };

        sheet.getRow(1).height = 30;
        sheet.getRow(2).height = 30;

        sheet.mergeCells('A3:E3');

        sheet.getCell('A3').value =
            'Quality goodies for your furbabies!';

        sheet.getCell('A3').font = {
            italic: true,
            size: 11,
            color: { argb: dark }
        };

        sheet.getCell('A3').alignment = {
            horizontal: 'center'
        };

        // Report title
        sheet.mergeCells('A4:E4');

        sheet.getCell('A4').value =
            title.toUpperCase();

        sheet.getCell('A4').font = {
            bold: true,
            size: 16,
            color: { argb: 'FFFFFFFF' }
        };

        sheet.getCell('A4').fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: brown }
        };

        sheet.getCell('A4').alignment = {
            horizontal: 'center',
            vertical: 'middle'
        };

        sheet.getRow(4).height = 30;

        // Report filters
        sheet.mergeCells('A5:E5');

        sheet.getCell('A5').value =
            'Product / Service: ' +
            selectedProductLabel;

        sheet.mergeCells('A6:E6');

        sheet.getCell('A6').value =
            'Period: ' +
            (selectedFrom
                ? formatDay(selectedFrom)
                : 'Any date') +
            ' to ' +
            (selectedTo
                ? formatDay(selectedTo)
                : 'Any date');

        sheet.mergeCells('A7:E7');

        sheet.getCell('A7').value =
            'Search filter: ' +
            (selectedSearch || 'None');

        // Table header
        const header = sheet.getRow(8);

        header.values = columns;
        header.height = 28;

        header.eachCell(cell => {

            cell.font = {
                bold: true,
                color: { argb: 'FFFFFFFF' },
                size: 11
            };

            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: brown }
            };

            cell.alignment = {
                horizontal: 'center',
                vertical: 'middle',
                wrapText: true
            };
        });

        // Report records
        entries.forEach((entry, index) => {

            const row = sheet.addRow([
                String(entry[0] ?? ''),
                String(entry[1] ?? ''),
                String(entry[2] ?? ''),
                String(entry[3] ?? ''),
                bookingReport
                    ? String(entry[4] ?? '')
                    : Number(entry[4])
            ]);

            row.height = Math.min(
                120,
                Math.max(
                    25,
                    Math.ceil(
                        String(entry[3] ?? '').length / 48
                    ) * 15
                )
            );

            row.eachCell(cell => {

                cell.font = {
                    name: 'Calibri',
                    size: 11,
                    color: { argb: dark }
                };

                cell.alignment = {
                    vertical: 'middle',
                    wrapText: true
                };

                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: {
                        argb: index % 2 === 0
                            ? cream
                            : 'FFFFFFFF'
                    }
                };

                cell.border = {
                    bottom: {
                        style: 'thin',
                        color: { argb: 'FFE2D4C8' }
                    }
                };
            });

            if (!bookingReport) {

                row.getCell(5).numFmt =
                    '"₱"#,##0.00';
            }
        });

        const lastDataRow = 8 + entries.length;

        // Table filters
        sheet.autoFilter =
            'A8:E' + lastDataRow;

        sheet.addRow([]);

        // Total records
        const countRow = sheet.addRow([
            bookingReport
                ? 'Total Bookings'
                : 'Total Transactions',
            entries.length
        ]);

        countRow.font = {
            bold: true,
            color: { argb: dark }
        };

        // Total sales
        if (!bookingReport) {

            const totalRow = sheet.addRow([
                'TOTAL SALES',
                '',
                '',
                '',
                {
                    formula:
                        'SUM(E9:E' + lastDataRow + ')',
                    result: salesRevenue(entries)
                }
            ]);

            sheet.mergeCells(
                'A' + totalRow.number +
                ':D' + totalRow.number
            );

            totalRow.height = 28;

            totalRow.font = {
                bold: true,
                size: 13,
                color: { argb: 'FFFFFFFF' }
            };

            for (let col = 1; col <= 5; col++) {

                totalRow.getCell(col).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: brown }
                };
            }

            totalRow.getCell(5).numFmt =
                '"₱"#,##0.00';

        } else {

            sheet.addRow([
                'Scheduled',
                entries.filter(
                    entry => entry[4] === 'Scheduled'
                ).length
            ]);

            sheet.addRow([
                'Completed',
                entries.filter(
                    entry => entry[4] === 'Completed'
                ).length
            ]);
        }

        sheet.addRow([]);

        // Report footer
        const footerRows = [
            'Generated by: ' + generatedBy,
            'Date and time generated: ' + generatedAt,
            'Time zone: Asia/Manila',
            'System-generated report — REMS'
        ];

        if (!bookingReport && selectedProductValue) {

            footerRows.push(
                'Amounts represent full matching transactions.'
            );
        }

        footerRows.forEach(value => {

            const row = sheet.addRow([value]);

            sheet.mergeCells(
                'A' + row.number +
                ':E' + row.number
            );

            row.height = 20;

            row.font = {
                italic: true,
                size: 10,
                color: { argb: dark }
            };
        });

        // Print settings
        sheet.pageSetup = {
            paperSize: 9,
            orientation: 'landscape',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            printTitlesRow: '8:8'
        };

        sheet.pageSetup.printArea =
            'A1:E' + sheet.rowCount;

        // Download Excel
        const buffer =
            await workbook.xlsx.writeBuffer();

        const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });

        const url = URL.createObjectURL(blob);

        const download = document.createElement('a');

        download.href = url;

        download.download =
            'rems-' +
            (bookingReport
                ? 'bookings-'
                : 'sales-') +
            reportDate +
            '.xlsx';

        document.body.append(download);

        download.click();

        download.remove();

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 1000);

        operationMessage.textContent =
            'Excel report downloaded successfully.';

    } catch (error) {

        console.error(error);

        operationMessage.textContent =
            'Could not export Excel: ' +
            error.message;

    } finally {

        if (activeOperation === 'Reports') {
            renderOperation();
        }
    }
}

// Export PDF
exportSalesPdfButton.addEventListener(
    'click',
    async () => {

    if (
        activeOperation !== 'Reports' ||
        exportSalesPdfButton.disabled ||
        isStaff
    ) return;

    const entries = filteredOperations()
        .map(({ entry }) => entry);

    if (!entries.length) return;

    const bookingReport = Boolean(
        selectedReportService(reportProduct.value)
    );

    const columns = bookingReport
        ? bookingReportColumns
        : sections.Reports.columns;

    const title = bookingReport
        ? 'SERVICE BOOKING REPORT'
        : 'SALES REPORT';

    // Report filters
    const selectedProductLabel =
        retail('#report-product-selection').textContent;

    const selectedProductValue = reportProduct.value;
    const selectedFrom = reportFrom.value;
    const selectedTo = reportTo.value;
    const selectedSearch = operationSearch.value.trim();
    const reportDate = localDate();

    const generatedBy =
        admin.dataset.username || 'Admin';

    const generatedAt =
        new Intl.DateTimeFormat('en-PH', {
            dateStyle: 'long',
            timeStyle: 'medium',
            timeZone: 'Asia/Manila'
        }).format(new Date());

    // Theme
    const brown = [184, 75, 41];
    const cream = [255, 243, 232];
    const dark = [73, 51, 40];
    const border = [226, 212, 200];

    try {

        const { jsPDF } = window.jspdf;

        const pdf = new jsPDF({
            orientation: 'landscape',
            unit: 'mm',
            format: 'a4'
        });

        const pageWidth =
            pdf.internal.pageSize.getWidth();

        const pageHeight =
            pdf.internal.pageSize.getHeight();

        const margin = 12;

        const tableWidth =
            pageWidth - margin * 2;

        const widths = [
            43,
            48,
            30,
            115,
            tableWidth - 236
        ];

        const bottom = pageHeight - 20;

        let y = 12;

        // Currency format
        const money = value =>
            'PHP ' +
            Number(value).toLocaleString(
                'en-PH',
                {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            );

        // Official REMS logo
        const reportLogo =
            await getRemsReportLogo();

        const logoSize = fitRemsReportLogo(
            reportLogo,
            42,
            20
        );

        const logo = reportLogo.dataUrl;

        // Report header
        function drawHeader() {

            y = 12;

            pdf.addImage(
                logo,
                'PNG',
                margin,
                y + (20 - logoSize.height) / 2,
                logoSize.width,
                logoSize.height
            );

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(18);
            pdf.setTextColor(...brown);

            pdf.text(
                "REM'S PET SUPPLIES & ACCESSORIES SHOP",
                pageWidth / 2,
                20,
                { align: 'center' }
            );

            pdf.setFont('helvetica', 'italic');
            pdf.setFontSize(10);
            pdf.setTextColor(...dark);

            pdf.text(
                'Quality goodies for your furbabies!',
                pageWidth / 2,
                27,
                { align: 'center' }
            );

            y = 36;

            // Report title
            pdf.setFillColor(...brown);

            pdf.rect(
                margin,
                y,
                tableWidth,
                11,
                'F'
            );

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(14);
            pdf.setTextColor(255, 255, 255);

            pdf.text(
                title,
                pageWidth / 2,
                y + 7.3,
                { align: 'center' }
            );

            y += 17;

            pdf.setTextColor(...dark);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(10);

            // Report filters
            const filters = [
                'Product / Service: ' +
                    selectedProductLabel,

                'Period: ' +
                    (selectedFrom
                        ? formatDay(selectedFrom)
                        : 'Any date') +
                    ' to ' +
                    (selectedTo
                        ? formatDay(selectedTo)
                        : 'Any date'),

                'Search filter: ' +
                    (selectedSearch || 'None')
            ];

            filters.forEach(value => {

                const lines = pdf.splitTextToSize(
                    value,
                    tableWidth - 4
                );

                lines.forEach(line => {

                    pdf.text(line, margin, y);

                    y += 5;
                });
            });

            y += 2;

            // Table headers
            pdf.setFillColor(...brown);

            pdf.rect(
                margin,
                y,
                tableWidth,
                10,
                'F'
            );

            pdf.setTextColor(255, 255, 255);
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(10);

            let x = margin;

            columns.forEach((column, index) => {

                pdf.text(
                    column,
                    x + widths[index] / 2,
                    y + 6.5,
                    { align: 'center' }
                );

                x += widths[index];
            });

            y += 10;
        }

        // New page
        function newPage() {

            pdf.addPage();

            drawHeader();
        }

        drawHeader();

        // Report table
        entries.forEach((entry, index) => {

            const values = [
                String(entry[0] ?? ''),
                String(entry[1] ?? ''),
                formatDay(entry[2]),
                String(entry[3] ?? ''),
                bookingReport
                    ? String(entry[4] ?? '')
                    : money(entry[4])
            ];

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9);

            const cells = values.map(
                (value, col) =>
                    pdf.splitTextToSize(
                        value,
                        widths[col] - 6
                    )
            );

            const lineCount = Math.max(
                ...cells.map(lines => lines.length)
            );

            let offset = 0;

            while (offset < lineCount) {

                const availableLines = Math.floor(
                    (bottom - y - 4) / 4.5
                );

                if (availableLines < 1) {

                    newPage();

                    continue;
                }

                const count = Math.min(
                    lineCount - offset,
                    availableLines
                );

                const rowHeight =
                    count * 4.5 + 4;

                const color = index % 2 === 0
                    ? cream
                    : [255, 255, 255];

                pdf.setFillColor(...color);

                pdf.rect(
                    margin,
                    y,
                    tableWidth,
                    rowHeight,
                    'F'
                );

                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(9);
                pdf.setTextColor(...dark);

                let x = margin;

                cells.forEach((lines, col) => {

                    lines.slice(
                        offset,
                        offset + count
                    ).forEach((line, lineIndex) => {

                        pdf.text(
                            line,
                            x + 3,
                            y + 5 + lineIndex * 4.5
                        );
                    });

                    x += widths[col];
                });

                pdf.setDrawColor(...border);

                pdf.line(
                    margin,
                    y + rowHeight,
                    pageWidth - margin,
                    y + rowHeight
                );

                y += rowHeight;

                offset += count;
            }
        });

        // Space for totals
        if (y + 62 > bottom) {
            newPage();
        }

        y += 8;

        pdf.setTextColor(...dark);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);

        pdf.text(
            bookingReport
                ? 'Total Bookings: ' + entries.length
                : 'Total Transactions: ' + entries.length,
            margin,
            y
        );

        y += 8;

        // Total sales
        if (!bookingReport) {

            pdf.setFillColor(...brown);

            pdf.rect(
                margin,
                y,
                tableWidth,
                12,
                'F'
            );

            pdf.setTextColor(255, 255, 255);
            pdf.setFontSize(13);

            pdf.text(
                'TOTAL SALES',
                margin + 5,
                y + 8
            );

            pdf.text(
                money(salesRevenue(entries)),
                pageWidth - margin - 5,
                y + 8,
                { align: 'right' }
            );

            y += 12;

        } else {

            const scheduled = entries.filter(
                entry => entry[4] === 'Scheduled'
            ).length;

            const completed = entries.filter(
                entry => entry[4] === 'Completed'
            ).length;

            pdf.text(
                'Scheduled: ' + scheduled,
                margin,
                y
            );

            y += 6;

            pdf.text(
                'Completed: ' + completed,
                margin,
                y
            );

            y += 6;
        }

        // Report footer
        y += 10;

        pdf.setTextColor(...dark);
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(10);

        const footer = [
            'Generated by: ' + generatedBy,
            'Date and time generated: ' + generatedAt,
            'Time zone: Asia/Manila',
            'System-generated report - REMS'
        ];

        if (!bookingReport && selectedProductValue) {

            footer.push(
                'Amounts represent full matching transactions.'
            );
        }

        footer.forEach(value => {

            const lines = pdf.splitTextToSize(
                value,
                tableWidth
            );

            lines.forEach(line => {

                if (y > bottom) {

                    pdf.addPage();

                    y = margin;

                    pdf.setFont('helvetica', 'italic');
                    pdf.setFontSize(10);
                    pdf.setTextColor(...dark);
                }

                pdf.text(line, margin, y);

                y += 5;
            });
        });

        // Page numbers
        const totalPages = pdf.getNumberOfPages();

        for (
            let page = 1;
            page <= totalPages;
            page++
        ) {

            pdf.setPage(page);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9);
            pdf.setTextColor(...dark);
            pdf.setDrawColor(...border);

            pdf.line(
                margin,
                pageHeight - 15,
                pageWidth - margin,
                pageHeight - 15
            );

            pdf.text(
                'REMS | ' + title,
                margin,
                pageHeight - 9
            );

            pdf.text(
                'Page ' + page +
                ' of ' + totalPages,
                pageWidth - margin,
                pageHeight - 9,
                { align: 'right' }
            );
        }

        // Download PDF
        pdf.save(
            'rems-' +
            (bookingReport
                ? 'bookings-'
                : 'sales-') +
            reportDate +
            '.pdf'
        );

        operationMessage.textContent =
            'PDF report downloaded successfully.';

    } catch (error) {

        console.error(error);

        operationMessage.textContent =
            'Could not export PDF: ' +
            error.message;
    }
});


// Restores default operation filters and returns to the first result page.
function resetOperations() {
    operationSearch.value = '';
    operationFilter.value = '';
    reportProduct.value = '';
    reportPeriod.value = 'all';
    reportFrom.value = '';
    reportTo.value = '';
    operationPage = 1;
}

operationAction.addEventListener('click', () => {
    if (activeOperation === 'Reports') exportSales();
    else if (activeOperation === scheduleName && !records.Pets.length) operationMessage.textContent = 'Add a pet on the Pets page before scheduling an appointment.';
    else if (activeOperation === 'Pets' && !records.Customers.length) operationMessage.textContent = 'Add an owner on the Customers page before adding a pet.';
    else openOperation('add');
});
// Applies a preset date range and corresponding chart grouping before redrawing Reports.
function applySalesPeriod(period) {
    if (period === 'custom') {
        reportFrom.focus();
        return;
    }
    const today = localDate();
    const group = { today: 'day', week: 'day', month: 'week', year: 'year' }[period];
    if (group) {
        salesGroup = group;
        document.querySelectorAll('[data-sales-group]').forEach(button => {
            button.setAttribute('aria-pressed', button.dataset.salesGroup === salesGroup);
        });
    }
    reportPeriod.value = period;
    reportFrom.value = period === 'all' ? '' : salesPeriodStart(period, today);
    reportTo.value = period === 'all' ? '' : today;
    operationPage = 1;
    renderOperation();
}

reportPeriod.addEventListener('change', () => applySalesPeriod(reportPeriod.value));
dashboardSalesPeriod?.addEventListener('change', () => renderDashboardSales(localDate()));
if (dashboardSalesProduct) bindSalesPicker(dashboardSalesProduct, () => renderDashboardSales(localDate()));
bindSalesPicker(reportProduct, () => {
    operationPage = 1;
    renderOperation();
});
document.querySelector('#dashboard-sales-report')?.addEventListener('click', () => {
    reportProduct.value = dashboardSalesProduct.value;
    applySalesPeriod(dashboardSalesPeriod.value);
});
for (const field of [operationSearch, operationFilter, reportFrom, reportTo]) {
    field.addEventListener('input', () => {
        if (field === reportFrom || field === reportTo) reportPeriod.value = reportFrom.value || reportTo.value ? 'custom' : 'all';
        operationPage = 1;
        renderOperation();
    });
}
document.querySelector('#operation-reset').addEventListener('click', () => {
    resetOperations();
    renderOperation();
    operationSearch.focus();
});

// The Booking tab uses the appointment schedule renderer with customer-submitted rows only.
document.addEventListener('rems:section', event => {
    refreshDashboard();
    if (operations.hidden) return;
    const bookingPage = event.detail === 'Booking';
    activeOperation = bookingPage ? scheduleName : event.detail;
    const config = sections[activeOperation];
    const report = activeOperation === 'Reports';
    resetOperations();
    operationMessage.textContent = '';
    retail('#operations-title').textContent = bookingPage ? 'Booking' : config.title;
    retail('#operations-intro').textContent = bookingPage && isStaff ? 'View customer bookings, newest confirmed appointments first.' : bookingPage ? 'Manage appointment requests from the customer portal.' : config.description;
    operationAction.textContent = report ? 'Export Excel' : '+ ' + (activeOperation === scheduleName ? 'Schedule Appointment' : 'Add ' + config.noun);
    exportSalesPdfButton.hidden = !report;
    operationAction.hidden = isStaff ? activeOperation !== 'Pets' : activeOperation === 'Pets';
    operationAction.disabled = false;
    operationSearch.placeholder = config.search;
    operationSearch.setAttribute('aria-label', config.search);
    retail('#operation-filter-label').hidden = report;
    retail('#operation-filter-name').textContent = config.filter ?? '';
    retail('#report-dates').hidden = !report;
    retail('#report-trend').hidden = !report;
    if (!report) renderOperationFilter();
    renderOperation();
});
