/* Customer portal controller. It handles catalog variants, pickup checkout, pet registration, appointment requests and the notification inbox. */

const portal = document.querySelector('#customer-portal');
const getPortal = selector => portal.querySelector(selector);
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const portalDate = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
const monthFormat = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('en-PH', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' });
const priceCents = amount => Math.round(Number(amount) * 100);
const formatMoney = amount => currency.format(amount);
const portalDateObject = value => new Date(value + 'T00:00:00Z');
const bookingForm = getPortal('#portal-booking-form');
const petForm = getPortal('#portal-pet-form');
const notificationInbox = getPortal('#portal-notifications');
const markNotificationsRead = getPortal('#portal-notification-read');
const receiptDialog = getPortal('#portal-receipt');
// Cart keys are exact inventory variant IDs so two sizes of the same product can be reserved separately.
const cart = new Map();
const shopVariantSelections = new Map();
let data = { products: [], days: [], hotelDays: [], hotelCapacity: 0, orders: [], bookings: [], pets: [], ready: false,
    pausedModules: JSON.parse(portal.dataset.pausedModules) };
let date = '';
let time = '';
let month = '';
let checkoutId = '';
let loading = false;
let saving = false;
let activePage = 'shop';
let displayedBookingPet;
let markingNotifications = false;
let renderedNotificationList;

// Creates a portal element and sets its optional class and text without interpreting customer input as markup.
function element(tag, className = '', text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// Creates a non-submit portal button and registers its click handler.
function portalButton(text, action, className = 'filter') {
    const button = element('button', className, text);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
}

// Shows feedback in the portal status area and marks errors visually.
function notice(text, isError = false) {
    const line = getPortal('#portal-status');
    line.classList.toggle('portal-error', isError);
    line.textContent = text;
}

// Sends the portal action and CSRF token to index.php and turns a failed JSON response into a readable error.
async function request(action, fields = {}) {
    const body = new FormData();
    body.set('action', action);
    body.set('csrf', portal.dataset.csrf);
    for (const [key, value] of Object.entries(fields)) body.set(key, JSON.stringify(value));
    const response = await fetch(location.pathname, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Please try again.');
    return result;
}

// Switches the active customer tab, updates its accessibility state and rerenders the portal.
function showPortalPage(page) {
    activePage = page;
    for (const button of portal.querySelectorAll('[data-portal-page]')) {
        if (button.dataset.portalPage === page) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    renderPortal();
}

// Shows an approved file or inline photo source and falls back to the catalog icon if the image fails.
function productImage(product) {
    const frame = element('div', 'retail-product-picture', product.icon);
    if (/^(?:assets\/catalog-[1-6]\.jpg|data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*)$/.test(product.photo)) {
        const image = element('img');
        image.alt = '';
        image.src = product.photo;
        image.addEventListener('error', () => { frame.textContent = product.icon; });
        frame.replaceChildren(image);
    }
    return frame;
}

// Match the same product, unit and price
function customerFefoKey(product) {
    return JSON.stringify([
        String(product.productName ?? product.name)
            .trim().toLowerCase(),
        String(product.category)
            .trim().toLowerCase(),
        product.unit ?? '',
        priceCents(product.price)
    ]);
}

function customerFefoBatches(product) {
    const key = customerFefoKey(product);

    return data.products.filter(
        item => customerFefoKey(item) === key
    );
}

// Available batches
function customerFefoAvailable(product) {
    return customerFefoBatches(product)
        .filter(item =>
            item.stock > 0 &&
            !catalogIsExpired(item)
        )
        .sort((a, b) => {

            const first =
                a.expiryDate || '9999-12-31';

            const second =
                b.expiryDate || '9999-12-31';

            if (first !== second) {
                return first < second ? -1 : 1;
            }

            return a.id < b.id ? -1 :
                a.id > b.id ? 1 : 0;
        });
}

// Combined stock
function customerFefoStock(product) {
    return customerFefoAvailable(product)
        .reduce(
            (sum, item) =>
                sum + Number(item.stock),
            0
        );
}

// Combined cart quantity
function customerFefoQuantity(product) {
    return customerFefoBatches(product)
        .reduce(
            (sum, item) =>
                sum + (cart.get(item.id) ?? 0),
            0
        );
}

// Allocate earliest expiry first
function customerFefoPlan(product, quantity) {

    if (
        !Number.isSafeInteger(quantity) ||
        quantity < 0 ||
        quantity > 1000
    ) {
        return null;
    }

    const plan = new Map();

    let needed = quantity;

    for (const batch of customerFefoAvailable(product)) {

        if (!needed) break;

        const take = Math.min(
            Number(batch.stock),
            needed
        );

        plan.set(batch.id, take);

        needed -= take;
    }

    return needed === 0 ? plan : null;
}

// Check correct batch allocation
function customerFefoMatches(product) {

    const plan = customerFefoPlan(
        product,
        customerFefoQuantity(product)
    );

    return plan !== null &&
        customerFefoBatches(product).every(
            batch =>
                (cart.get(batch.id) ?? 0) ===
                (plan.get(batch.id) ?? 0)
        );
}

// Set cart quantity
function setCartQuantity(id, quantity) {

    if (saving) return false;

    const product = data.products.find(
        item => item.id === id
    );

    if (!product) return false;

    const plan = customerFefoPlan(
        product,
        quantity
    );

    if (!plan) {

        notice(
            'Check the available stock and quantity.',
            true
        );

        return false;
    }

    const next = new Map(cart);

    // Remove old allocation
    for (const batch of customerFefoBatches(product)) {
        next.delete(batch.id);
    }

    // Apply new allocation
    for (const [key, value] of plan) {
        next.set(key, value);
    }

    if (next.size > 50) {

        notice(
            'Too many items in the reservation.',
            true
        );

        return false;
    }

    const changed =
        next.size !== cart.size ||
        [...next].some(
            ([key, value]) => cart.get(key) !== value
        );

    if (changed) {

        checkoutId = '';

        cart.clear();

        for (const [key, value] of next) {
            cart.set(key, value);
        }
    }

    notice('');

    return true;
}

// Adjust quantity
function adjustCart(id, delta) {

    if (saving) return;

    const product = data.products.find(
        item => item.id === id
    );

    if (
        product &&
        setCartQuantity(
            id,
            customerFefoQuantity(product) + delta
        )
    ) {
        renderShop();
    }
}

/// Category filter
function updateShopCategoryFilter() {

    const select = getPortal('#portal-category-filter');
    const selected = select.value;

    const categories = [...new Set(
        data.products
            .map(product => String(product.category ?? '').trim())
            .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));

    const current = [...select.options]
        .slice(1)
        .map(option => option.value);

    if (JSON.stringify(current) !== JSON.stringify(categories)) {

        select.replaceChildren(
            new Option('All Categories', '')
        );

        for (const category of categories) {

            select.add(
                new Option(category, category)
            );
        }

        select.value = categories.includes(selected)
            ? selected
            : '';
    }

    return select.value;
}

// Combined stock in catalog
function renderShopCatalog() {

    const query = getPortal('#portal-search')
        .value.toLowerCase().trim();

    const category = updateShopCategoryFilter();

    const list = getPortal('#portal-products');

    const grouped = new Map();

    for (const product of data.products) {

        grouped.set(
            customerFefoKey(product),
            product
        );
    }

    const variants = [...grouped.values()]
        .map(product => {

            const selected =
                customerFefoAvailable(product)[0]
                ?? product;

            return {
                ...selected,

                name:
                    selected.productName ??
                    selected.name,

                label: selected.name,

                stock: customerFefoStock(product)
            };
        });

    // Search and category filter
    const matches = groupCatalogVariants(
        variants,

        variant => {

            const matchesSearch = (
                variant.label + ' ' +
                variant.category
            ).toLowerCase().includes(query);

            const matchesCategory =
                category === '' ||
                String(variant.category).trim() === category;

            return matchesSearch && matchesCategory;
        },

        shopVariantSelections
    );

    list.replaceChildren();

    if (!matches.length) {

        list.append(
            element(
                'p',
                'operation-empty',

                data.ready
                    ? 'No matching products.'
                    : 'The catalog is getting ready.'
            )
        );
    }

    for (const group of matches) {

        list.append(
            catalogVariantCard(group, {

                selections: shopVariantSelections,

                formatPrice: formatMoney,

                picture: productImage,

                stockText: stock =>
                    stock
                        ? stock + ' in stock'
                        : 'Out of stock',

                canAdd: variant =>
                    !saving &&
                    Math.min(1000, variant.stock) >
                    customerFefoQuantity(variant),

                addVariant: id =>
                    adjustCart(id, 1)
            })
        );
    }
}

// Render customer cart
function renderShop() {

    renderShopCatalog();

    const lines = getPortal('#portal-cart-lines');

    lines.replaceChildren();

    const grouped = new Map();

    for (const [id] of cart) {

        const product = data.products.find(
            item => item.id === id
        );

        if (!product) {

            const row = element(
                'div',
                'portal-cart-line'
            );

            const remove = portalButton(
                'Remove',
                () => {

                    cart.delete(id);

                    checkoutId = '';

                    renderShop();
                }
            );

            remove.disabled = saving;

            row.append(
                element(
                    'strong',
                    '',
                    'Unavailable product'
                ),
                remove
            );

            lines.append(row);

            continue;
        }

        grouped.set(
            customerFefoKey(product),
            product
        );
    }

    for (const product of grouped.values()) {

        const id = product.id;

        const quantity =
            customerFefoQuantity(product);

        const stock =
            customerFefoStock(product);

        const max = Math.min(1000, stock);

        const row = element(
            'div',
            'portal-cart-line'
        );

        const controls = element(
            'div',
            'quantity-buttons'
        );

        // Quantity buttons
        const less = portalButton(
            '−',
            () => adjustCart(id, -1),
            ''
        );

        const more = portalButton(
            '+',
            () => adjustCart(id, 1),
            ''
        );

        less.disabled = saving;

        more.disabled =
            saving || quantity >= max;

        // Quantity input
        const input = element(
            'input',
            'cart-quantity'
        );

        input.type = 'number';
        input.inputMode = 'numeric';
        input.min = '1';
        input.max = String(max);
        input.step = '1';
        input.required = true;
        input.value = String(quantity);
        input.disabled = saving;

        input.setAttribute(
            'aria-label',
            'Quantity for ' + product.name
        );

        // Stock warning
        const warning = element(
            'p',
            'stock-warning'
        );

        const updateWarning = () => {

            warning.textContent =
                !input.validity.valid

                    ? 'Enter a quantity from 1 to ' +
                        max + '.'

                    : !customerFefoMatches(product)

                        ? 'Stock changed. Remove and add this product again.'

                        : '';

            warning.hidden = !warning.textContent;
        };

        // Update quantity
        input.addEventListener('input', () => {

            if (input.validity.valid) {

                if (
                    setCartQuantity(
                        id,
                        input.valueAsNumber
                    )
                ) {

                    more.disabled =
                        input.valueAsNumber >= max;

                    renderShopCatalog();

                } else {

                    input.value = String(
                        customerFefoQuantity(product)
                    );
                }
            }

            updateWarning();

            updateCartSummary();
        });

        input.addEventListener('keydown', event => {

            if (event.key === 'Enter') {

                event.preventDefault();

                input.blur();
            }
        });

        // Remove product
        const remove = portalButton(
            'Remove',
            () => {

                if (setCartQuantity(id, 0)) {

                    renderShop();
                }
            }
        );

        remove.disabled = saving;

        updateWarning();

        controls.append(
            less,
            input,
            more
        );

        row.append(
            element(
                'strong',
                '',
                product.name
            ),

            controls,

            element(
                'small',
                '',
                'Available stock: ' + stock
            ),

            warning,

            remove
        );

        lines.append(row);
    }

    if (!cart.size) {

        lines.append(
            element(
                'p',
                'portal-help',
                'Your cart is empty.'
            )
        );
    }

    updateCartSummary();
}

// Validate and calculate cart total
function updateCartSummary() {

    let total = 0;

    let invalid =
        cart.size > 50 ||
        Boolean(
            getPortal('#portal-cart-lines')
                .querySelector('input:invalid')
        );

    for (const [id, quantity] of cart) {

        const product = data.products.find(
            item => item.id === id
        );

        if (
            !product ||
            catalogIsExpired(product) ||
            !Number.isSafeInteger(quantity) ||
            quantity < 1 ||
            quantity > product.stock ||
            !customerFefoMatches(product)
        ) {

            invalid = true;
        }

        total +=
            priceCents(product?.price ?? 0) *
            quantity;
    }

    getPortal('#portal-cart-count').textContent =
        cart.size

            ? '(' +
                [...cart.values()].reduce(
                    (a, b) => a + b,
                    0
                ) +
                ')'

            : '';

    getPortal('#portal-cart-total').textContent =
        formatMoney(total / 100);

    const pickupPaused =
        data.pausedModules.includes('pickup');

    getPortal('#portal-pickup-maintenance').hidden =
        !pickupPaused;

    getPortal('#portal-order').disabled =
        pickupPaused ||
        saving ||
        !cart.size ||
        invalid ||
        !data.ready;
}
// Moves the booking calendar by whole months using UTC arithmetic to keep date-only values stable.
function monthOffset(offset) {
    const start = portalDateObject(month + '-01');
    start.setUTCMonth(start.getUTCMonth() + offset);
    return start.toISOString().slice(0, 7);
}

// Select the availability for the chosen service.
function isHotelBooking() {
    return bookingForm.elements.service.value === 'Pet Hotel Check-in';
}

function bookingDays() {
    return isHotelBooking() ? (data.hotelDays ?? []) : data.days;
}

// Validate every reserved night, excluding checkout day.
function hotelNightsAvailable(days, start, end, maxDate, capacity) {
    if (!(capacity > 0) || !start || !end || !maxDate || end <= start || end > maxDate) return false;
    const from = portalDateObject(start);
    const to = portalDateObject(end);
    if (!Number.isFinite(+from) || !Number.isFinite(+to) ||
        from.toISOString().slice(0, 10) !== start || to.toISOString().slice(0, 10) !== end) return false;
    const byDate = new Map(days.map(day => [day.date, day.remaining]));
    for (const day = from; day < to; day.setUTCDate(day.getUTCDate() + 1)) {
        if (!(byDate.get(day.toISOString().slice(0, 10)) > 0)) return false;
    }
    return true;
}

// Pet Hotel range selection: first click check-in, second click check-out.
function hotelRangeEnd() {
    return getPortal('#portal-hotel-checkout').value;
}

function resetHotelDates() {
    date = '';
    time = '';
    getPortal('#portal-hotel-checkout').value = '';
}

function calendarDateAvailable(value, days, hotel, checkout) {
    if (!data.ready || saving || data.pausedModules.includes('booking')) return false;
    const canStart = days.get(value)?.slots.some(slot => slot.available) ?? false;
    if (!hotel) return canStart;
    if (!bookingForm.elements.pet.value || Number(data.hotelCapacity) < 1) return false;
    if (date && !checkout && value > date) {
        return hotelNightsAvailable(data.hotelDays ?? [], date, value,
            data.hotelMaxCheckoutDate, Number(data.hotelCapacity));
    }
    return canStart || value === date;
}

// Calendar uses the existing server-provided availability for each service.
function renderCalendar() {
    const calendar = getPortal('#calendar-days');
    calendar.replaceChildren();
    const availableDays = bookingDays();
    const hotel = isHotelBooking();
    const checkout = hotel ? hotelRangeEnd() : '';
    calendar.classList.toggle('hotel-range-calendar', hotel);
    if (!month || !availableDays.length) {
        getPortal('#month-back').disabled = getPortal('#month-next').disabled = true;
        return;
    }
    const days = new Map(availableDays.map(row => [row.date, row]));
    const first = portalDateObject(month + '-01');
    const lastDate = hotel ? (data.hotelMaxCheckoutDate || availableDays.at(-1).date) : availableDays.at(-1).date;
    getPortal('#calendar-month').textContent = monthFormat.format(first);
    getPortal('#month-back').disabled = saving || month <= availableDays[0].date.slice(0, 7);
    getPortal('#month-next').disabled = saving || month >= lastDate.slice(0, 7);
    for (const weekday of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) calendar.append(element('span', 'calendar-weekday', weekday));
    for (let i = 0; i < first.getUTCDay(); i++) calendar.append(element('span'));
    for (let cursor = first; cursor.toISOString().slice(0, 7) === month; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        const value = cursor.toISOString().slice(0, 10);
        const available = calendarDateAvailable(value, days, hotel, checkout);
        const isStart = value === date;
        const isEnd = hotel && value === checkout;
        const inRange = hotel && checkout && value > date && value < checkout;
        const dateButton = portalButton(cursor.getUTCDate(), () => {
            if (!calendarDateAvailable(value, days, hotel, hotel ? hotelRangeEnd() : '')) return;
            if (hotel && date && !hotelRangeEnd() && value > date) {
                getPortal('#portal-hotel-checkout').value = value;
            } else if (hotel && value === date && !hotelRangeEnd()) {
                resetHotelDates();
            } else {
                date = value;
                time = '';
                getPortal('#portal-hotel-checkout').value = '';
            }
            renderCalendar();
            renderSlots();
            if (hotel) {
                calendar.querySelector('[data-date="' + value + '"]')?.focus();
            } else {
                getPortal('#booking-slots button:not(:disabled)')?.focus();
            }
        }, 'calendar-day');
        dateButton.dataset.date = value;
        dateButton.disabled = !available;
        dateButton.classList.toggle('hotel-range-start', hotel && isStart);
        dateButton.classList.toggle('hotel-range-end', hotel && isEnd);
        dateButton.classList.toggle('hotel-range-middle', Boolean(inRange));
        dateButton.setAttribute('aria-label', dayFormat.format(cursor) +
            (hotel && isStart ? ', check-in' : isEnd ? ', check-out' : inRange ? ', reserved night in selected stay' : '') +
            (available ? '' : ', unavailable for selection'));
        dateButton.setAttribute('aria-pressed', isStart || isEnd || inRange ? 'true' : 'false');
        calendar.append(dateButton);
    }
}

// Displays the chosen day’s appointment times and keeps the current slot selection visible.
function renderSlots() {
    const selected = bookingDays().find(day => day.date === date);
    const area = getPortal('#booking-slots');
    area.replaceChildren();
    getPortal('#booking-selected-date').textContent = selected ? dayFormat.format(portalDateObject(date)) + ' · ' +
        selected.remaining + (isHotelBooking() ? ' accommodation(s) left for this night' : ' booking(s) left') : 'Choose a date to see available times.';
    for (const slot of selected?.slots ?? []) {
        const button = portalButton(slot.time, () => {
            time = slot.time;
            for (const option of area.children) option.setAttribute('aria-pressed', option === button ? 'true' : 'false');
            updateBookingSubmit();
        });
        button.disabled = !slot.available || saving;
        button.setAttribute('aria-pressed', time === slot.time ? 'true' : 'false');
        area.append(button);
    }
    updateBookingSubmit();
}

// Replace manual checkout typing with a calendar-controlled date summary.
function setupHotelRange() {
    const checkout = getPortal('#portal-hotel-checkout');
    const fields = getPortal('#portal-hotel-fields');
    const label = checkout.closest('label') || fields.querySelector('label[for="portal-hotel-checkout"]');
    if (label) label.classList.add('hotel-range-original-input');
    checkout.type = 'hidden';
    checkout.required = false;
    const summary = element('div', 'hotel-range-summary');
    const makeDate = (label, id) => {
        const item = element('div', 'hotel-range-date');
        const value = element('strong', '', 'Select date');
        value.id = id;
        item.append(element('small', '', label), value);
        return item;
    };
    summary.append(makeDate('Check-in', 'hotel-range-checkin'), makeDate('Check-out', 'hotel-range-checkout'));
    const reset = portalButton('Clear dates', () => {
        if (saving) return;
        resetHotelDates();
        renderCalendar();
        renderSlots();
    }, 'hotel-range-reset');
    reset.id = 'hotel-range-reset';
    fields.prepend(summary, reset);
}

function updateBookingSubmit() {
    const selected = bookingDays().find(day => day.date === date);
    const isHotel = isHotelBooking();
    const checkout = getPortal('#portal-hotel-checkout');
    const setup = getPortal('#portal-hotel-setup-notice');
    const capacity = Number(data.hotelCapacity ?? 0);
    const maxDate = data.hotelMaxCheckoutDate ?? '';
    const petSelected = Boolean(bookingForm.elements.pet.value);
    let nights = 0;
    let stayAvailable = false;
    if (!isHotel || !date) checkout.value = '';
    if (isHotel && date && checkout.value) {
        stayAvailable = hotelNightsAvailable(data.hotelDays ?? [], date, checkout.value, maxDate, capacity);
        nights = Math.round((portalDateObject(checkout.value) - portalDateObject(date)) / 86400000);
    }
    getPortal('#hotel-range-checkin').textContent = isHotel && date ? dayFormat.format(portalDateObject(date)) : 'Select date';
    getPortal('#hotel-range-checkout').textContent = isHotel && checkout.value ? dayFormat.format(portalDateObject(checkout.value)) : 'Select date';
    getPortal('#hotel-range-reset').disabled = saving || !date;
    getPortal('#portal-stay-nights').textContent = Math.max(0, nights) + (nights === 1 ? ' night' : ' nights');
    const instruction = capacity < 1 ? 'Pet Hotel availability is not configured yet.' :
        !petSelected ? 'Select your pet first.' :
        !date ? 'Select a check-in date on the calendar.' :
        !checkout.value ? 'Select a later check-out date on the same calendar.' :
        !stayAvailable ? 'One or more selected nights are unavailable. Clear dates and try again.' :
        !time ? 'All nights available. Choose a check-in time.' : 'Accommodation is available for all selected nights.';
    if (setup) setup.textContent = instruction;
    getPortal('#booking-calendar-help').textContent = isHotel ? instruction : 'Choose an available appointment date.';
    getPortal('#portal-book').disabled = saving || !data.ready || data.pausedModules.includes('booking') ||
        !petSelected || !selected?.slots.some(slot => slot.time === time && slot.available) ||
        (isHotel && !stayAvailable);
}

// Displays the pickup receipt details and prepares the same text for download and printing.
// Current receipt
let currentReceiptDetails = '';

// Escape text
function escapeReceiptHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// Modern receipt
function renderModernReceipt(order, targetId, datetimeId) {

    const target = getPortal(targetId);
    const dateTarget = getPortal(datetimeId);

    const orderDate = new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila'
    }).format(new Date(order.created));

    dateTarget.textContent = orderDate;

    const itemsHtml = order.items.map(item => {

        const quantity = Number(item.quantity);

        const unitPrice = priceCents(item.price);

        const amount = quantity * unitPrice / 100;

        return `
            <div class="receipt-item">

                <span style="width:35px; flex-shrink:0;">
                    ${quantity}
                </span>

                <div class="receipt-item-name">

                    ${escapeReceiptHtml(item.name)}

                    <div style="font-size:12px; font-weight:400;">
                        ${formatMoney(unitPrice / 100)} each
                    </div>

                </div>

                <span class="receipt-item-amount">
                    ${formatMoney(amount)}
                </span>

            </div>
        `;

    }).join('');

    let note = '';

    if (order.status === 'Pending acceptance') {

        note = 'Waiting for staff to accept your reservation.';

    } else if (order.status === 'Accepted') {

        note = 'Pay when you pick up your order.';

    } else if (order.status === 'Completed') {

        note = 'Your order has been completed.';

    } else if (order.status === 'Cancelled') {

        note = 'This reservation has been cancelled.';
    }

    target.innerHTML = `

        <div class="receipt-section">

            <div style="display:flex; justify-content:space-between; gap:12px;">

                <span>Order No.</span>

                <strong>
                    ${escapeReceiptHtml(order.id)}
                </strong>

            </div>

            <div style="display:flex; justify-content:space-between; gap:12px;">

                <span>Status</span>

                <strong>
                    ${escapeReceiptHtml(order.status)}
                </strong>

            </div>

        </div>

        <div class="receipt-section">

            <div class="receipt-label-row"
                style="border-bottom:2px solid #111; padding-bottom:8px;">

                <span>QTY</span>

                <span style="flex:1;">DESCRIPTION</span>

                <span>AMOUNT</span>

            </div>

            <div class="receipt-items">

                ${itemsHtml}

            </div>

        </div>

        <div class="receipt-summary"
            style="border-top:1px solid #111; padding-top:16px; max-width:100%;">

            <div class="receipt-summary-row total">

                <span>ORDER TOTAL</span>

                <span>
                    ${formatMoney(order.total)}
                </span>

            </div>

        </div>

        ${note ? `
            <div class="receipt-note">
                ${escapeReceiptHtml(note)}
            </div>
        ` : ''}

    `;
}

// Current order
let currentReceiptOrder = null;

// View receipt
function viewOrderReceipt(order) {

    currentReceiptOrder = order;

    const items = order.items.map(item => {

        const unitPrice = priceCents(item.price);

        return item.quantity + ' × ' +
            item.name + ' @ ' +
            formatMoney(unitPrice / 100) +
            ' = ' +
            formatMoney(
                item.quantity * unitPrice / 100
            );
    });

    currentReceiptDetails = [
        'Rem’s Pet Supplies & Accessories Shop',
        'Order ' + order.id,
        portalDate.format(new Date(order.created)) +
            ' · ' + order.status,
        '',
        ...items,
        '',
        'Order total ' + formatMoney(order.total)
    ].join('\n');

    renderModernReceipt(
        order,
        '#portal-receipt-content',
        '#portal-receipt-datetime'
    );

    renderModernReceipt(
        order,
        '#portal-print-content',
        '#portal-print-datetime'
    );

    getPortal('#portal-receipt-download')
        .dataset.orderId = order.id;

    receiptDialog.showModal();
}

// Modern PDF receipt
async function downloadModernOrderReceipt(order) {

    const { jsPDF } = window.jspdf;

    const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    const pageWidth =
        pdf.internal.pageSize.getWidth();

    const pageHeight =
        pdf.internal.pageSize.getHeight();

    const width = 110;

    const left = (pageWidth - width) / 2;

    const right = left + width;

    const bottom = pageHeight - 20;

    let y = 15;

    // Currency
    const money = value =>
        'PHP ' + Number(value).toLocaleString(
            'en-PH',
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }
        );

    // Black and white logo
    const image = await loadReceiptLogo();

    const canvas = document.createElement('canvas');

    const scale = Math.min(
        1,
        960 / image.naturalWidth
    );

    canvas.width = Math.round(
        image.naturalWidth * scale
    );

    canvas.height = Math.round(
        image.naturalHeight * scale
    );

    const ctx = canvas.getContext('2d');

    ctx.filter = 'grayscale(100%) contrast(125%)';

    ctx.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height
    );

    const logo = canvas.toDataURL('image/png');

    const logoScale = Math.min(
        65 / canvas.width,
        30 / canvas.height
    );

    const logoWidth = canvas.width * logoScale;

    const logoHeight = canvas.height * logoScale;

    // Order date
    const orderDate =
        new Intl.DateTimeFormat('en-PH', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Manila'
        }).format(new Date(order.created));

    // Divider
    function divider(thickness = 0.3) {

        pdf.setDrawColor(0, 0, 0);

        pdf.setLineWidth(thickness);

        pdf.line(left, y, right, y);
    }

    // Metadata
    function metadata(label, value) {

        pdf.setFontSize(10);
        pdf.setFont('helvetica', 'bold');

        const lines = pdf.splitTextToSize(
            String(value),
            width - 34
        );

        pdf.setFont('helvetica', 'normal');

        pdf.text(label, left, y);

        pdf.setFont('helvetica', 'bold');

        lines.forEach((line, index) => {

            pdf.text(
                line,
                right,
                y + index * 5,
                { align: 'right' }
            );
        });

        y += Math.max(1, lines.length) * 5 + 2;
    }

    // Receipt header
    function drawHeader() {

        y = 15;

        pdf.setTextColor(0, 0, 0);

        pdf.addImage(
            logo,
            'PNG',
            (pageWidth - logoWidth) / 2,
            y,
            logoWidth,
            logoHeight
        );

        y += logoHeight + 10;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(17);

        pdf.text(
            'PICKUP ORDER RECEIPT',
            pageWidth / 2,
            y,
            { align: 'center' }
        );

        y += 7;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(11);

        pdf.text(
            'Rem\'s Pet Supplies &',
            pageWidth / 2,
            y,
            { align: 'center' }
        );

        y += 5;

        pdf.text(
            'Accessories Shop',
            pageWidth / 2,
            y,
            { align: 'center' }
        );

        y += 9;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);

        pdf.text(
            orderDate,
            pageWidth / 2,
            y,
            { align: 'center' }
        );

        y += 8;

        divider();

        y += 7;

        // Order information
        metadata('Order No.', order.id);

        metadata('Status', order.status);

        y += 5;

        // Item columns
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);

        pdf.text('QTY', left, y);

        pdf.text(
            'DESCRIPTION',
            left + 14,
            y
        );

        pdf.text(
            'AMOUNT',
            right,
            y,
            { align: 'right' }
        );

        y += 3;

        divider(0.6);

        y += 7;
    }

    // New page
    function newPage() {

        pdf.addPage();

        drawHeader();
    }

    drawHeader();

    // Order items
    for (const item of order.items) {

        const quantity = Number(item.quantity);

        const unitPrice = priceCents(item.price);

        const amount =
            quantity * unitPrice / 100;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);

        const nameLines = pdf.splitTextToSize(
            String(item.name),
            60
        );

        let offset = 0;

        while (offset < nameLines.length) {

            const available = Math.floor(
                (bottom - y - 12) / 5
            );

            if (available < 1) {

                newPage();

                continue;
            }

            const count = Math.min(
                available,
                nameLines.length - offset
            );

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(10);

            if (offset === 0) {

                pdf.text(
                    String(quantity),
                    left,
                    y
                );

                pdf.text(
                    money(amount),
                    right,
                    y,
                    { align: 'right' }
                );
            }

            nameLines.slice(
                offset,
                offset + count
            ).forEach((line, index) => {

                pdf.text(
                    line,
                    left + 14,
                    y + index * 5
                );
            });

            y += count * 5;

            offset += count;
        }

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);

        pdf.text(
            money(unitPrice / 100) + ' each',
            left + 14,
            y
        );

        y += 9;
    }

    // Space for summary
    if (y + 60 > bottom) {
        newPage();
    }

    y += 5;

    divider(0.6);

    y += 9;

    // Total
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);

    pdf.text(
        'ORDER TOTAL',
        left,
        y
    );

    pdf.text(
        money(order.total),
        right,
        y,
        { align: 'right' }
    );

    y += 8;

    divider();

    // Order status note
    const notes = {

        'Pending acceptance':
            'Waiting for staff to accept your reservation.',

        'Accepted':
            'Pay when you pick up your order.',

        'Completed':
            'Your order has been completed.',

        'Cancelled':
            'This reservation has been cancelled.'
    };

    const note = notes[order.status] || '';

    if (note) {

        y += 8;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);

        const lines = pdf.splitTextToSize(
            note,
            width
        );

        pdf.text(lines, left, y);

        y += lines.length * 5;
    }

    // Thank you message
    y += 20;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);

    const footer = [
        'Thank you for your reservation!',
        'Come back soon for more goodies',
        'for your furbabies.'
    ];

    pdf.text(
        footer,
        pageWidth / 2,
        y,
        { align: 'center' }
    );

    // Page numbers
    const totalPages = pdf.getNumberOfPages();

    if (totalPages > 1) {

        for (
            let page = 1;
            page <= totalPages;
            page++
        ) {

            pdf.setPage(page);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9);

            pdf.text(
                'Page ' + page + ' of ' + totalPages,
                pageWidth / 2,
                pageHeight - 10,
                { align: 'center' }
            );
        }
    }

    // Download PDF
    pdf.save(order.id + '-receipt.pdf');
}

// Download PDF
getPortal('#portal-receipt-download')
    .addEventListener('click', async event => {

        if (!currentReceiptOrder) return;

        const button = event.currentTarget;

        const order = currentReceiptOrder;

        button.disabled = true;

        button.textContent = 'Generating PDF...';

        try {

            await downloadModernOrderReceipt(order);

        } catch (error) {

            console.error(error);

            alert(
                'Could not download receipt: ' +
                error.message
            );

        } finally {

            button.disabled = false;

            button.textContent = 'Download PDF';
        }
    });

// Print modern receipt
getPortal('#portal-receipt-print')
    .addEventListener('click', async () => {

        const receipt = document.querySelector(
            '.portal-receipt-paper'
        );

        if (!receipt) {
            alert('Receipt not found.');
            return;
        }

        const printWindow = window.open(
            '',
            '_blank',
            'width=800,height=900'
        );

        if (!printWindow) {
            alert('Please allow pop-ups to print the receipt.');
            return;
        }

        try {

            printWindow.document.open();

            printWindow.document.write(`
                <!DOCTYPE html>
                <html lang="en">

                <head>

                    <meta charset="UTF-8">

                    <title>REMS Pickup Order Receipt</title>

                    <style>

                        @page {
                            size: A4 portrait;
                            margin: 15mm;
                        }

                        * {
                            box-sizing: border-box;
                        }

                        body {
                            margin: 0;
                            padding: 20px;
                            background: #ffffff;
                            color: #111111;
                            font-family: Arial, sans-serif;
                            font-size: 14px;
                        }

                        .portal-receipt-paper {
                            width: 100%;
                            max-width: 430px;
                            margin: 0 auto;
                            padding: 20px 10px;
                            background: #ffffff;
                        }

                        /* Header */
                        .portal-receipt-header {
                            text-align: center;
                            margin-bottom: 28px;
                        }

                        .receipt-logo-wrap,
                        .logo {
                            display: flex;
                            justify-content: center;
                            align-items: center;
                            width: 100%;
                            margin: 0 auto 15px;
                        }

                        .brand-logo {
                            display: block;
                            width: 230px !important;
                            max-width: 100%;
                            height: auto !important;
                            object-fit: contain;
                        }

                        .portal-receipt-header h1 {
                            font-size: 24px;
                            font-weight: 800;
                            text-transform: uppercase;
                            margin: 18px 0 10px;
                        }

                        .receipt-shop-name {
                            font-size: 13px;
                            line-height: 1.6;
                            margin: 0;
                        }

                        .receipt-meta {
                            font-size: 13px;
                            font-weight: 600;
                            margin-top: 15px;
                        }

                        /* Divider */
                        .receipt-divider {
                            border-top: 1px solid #111111;
                            margin: 20px 0;
                        }

                        .receipt-section {
                            margin-bottom: 25px;
                            line-height: 1.8;
                        }

                        /* Items header */
                        .receipt-label-row {
                            display: grid !important;
                            grid-template-columns:
                                40px minmax(0, 1fr) 95px;
                            align-items: center;
                            gap: 10px;
                            font-size: 12px;
                            font-weight: 800;
                            padding-bottom: 10px;
                            border-bottom: 2px solid #111111;
                        }

                        .receipt-label-row span:last-child {
                            text-align: right;
                        }

                        /* Product rows */
                        .receipt-items {
                            padding-top: 12px;
                            padding-bottom: 15px;
                        }

                        .receipt-item {
                            display: grid !important;
                            grid-template-columns:
                                40px minmax(0, 1fr) 95px;
                            align-items: start;
                            gap: 10px;
                            font-size: 13px;
                            line-height: 1.6;
                            margin-bottom: 12px;
                            break-inside: avoid;
                        }

                        .receipt-item-name {
                            font-weight: 600;
                            overflow-wrap: anywhere;
                        }

                        .receipt-item-amount {
                            text-align: right;
                            font-weight: 700;
                            white-space: nowrap;
                        }

                        /* Total */
                        .receipt-summary {
                            width: 100%;
                            margin: 25px 0 0 auto;
                            padding-top: 15px;
                            border-top: 2px solid #111111;
                        }

                        .receipt-summary-row {
                            display: flex !important;
                            justify-content: space-between;
                            align-items: center;
                            gap: 12px;
                        }

                        .receipt-summary-row.total {
                            font-size: 18px;
                            font-weight: 800;
                        }

                        /* Order note */
                        .receipt-note {
                            margin-top: 20px;
                            font-size: 12px;
                            line-height: 1.6;
                            color: #333333;
                        }

                        /* Footer */
                        .portal-receipt-footer {
                            margin-top: 50px;
                            text-align: center;
                            font-size: 13px;
                            line-height: 1.8;
                        }

                        .portal-receipt-actions,
                        button {
                            display: none !important;
                        }

                        @media print {

                            body {
                                padding: 0;
                            }

                            .portal-receipt-paper {
                                width: 110mm;
                                max-width: 100%;
                                margin: 0 auto;
                                padding: 0;
                            }
                        }

                    </style>

                </head>

                <body></body>

                </html>
            `);

            printWindow.document.close();

            // Copy receipt
            const printReceipt =
                printWindow.document.importNode(
                    receipt,
                    true
                );

            printWindow.document.body.appendChild(
                printReceipt
            );

            // Convert logo to black and white
            const originalLogo =
                receipt.querySelector('.brand-logo');

            const printedLogo =
                printReceipt.querySelector('.brand-logo');

            if (originalLogo && printedLogo) {

                await originalLogo.decode();

                const canvas =
                    document.createElement('canvas');

                const scale = Math.min(
                    1,
                    800 / originalLogo.naturalWidth
                );

                canvas.width = Math.round(
                    originalLogo.naturalWidth * scale
                );

                canvas.height = Math.round(
                    originalLogo.naturalHeight * scale
                );

                const ctx = canvas.getContext('2d');

                ctx.filter = 'grayscale(100%) contrast(125%)';

                ctx.drawImage(
                    originalLogo,
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );

                printedLogo.src =
                    canvas.toDataURL('image/png');

                await printedLogo.decode();
            }

            printWindow.focus();

            printWindow.print();

        } catch (error) {

            console.error(error);

            printWindow.close();

            alert(
                'Could not print receipt: ' +
                error.message
            );
        }
    });

// Close receipt
getPortal('#portal-receipt')
    .querySelector('.close')
    ?.addEventListener('click', () => {

        receiptDialog.close();
    });

// Reschedule an upcoming booking without changing its pet, service or reference.
function openReschedule(booking) {
    if (saving || document.getElementById('portal-reschedule-dialog')) return;
    const [pet, service, oldDate, oldTime, , , id, , metadata] = booking;
    const hotel = service === 'Pet Hotel Check-in';
    const dialog = element('dialog', 'portal-card');
    dialog.id = 'portal-reschedule-dialog';
    dialog.style.width = 'min(440px, 90vw)';
    dialog.setAttribute('aria-labelledby', 'reschedule-title');
    const title = element('h2', '', 'Reschedule booking');
    title.id = 'reschedule-title';
    const form = element('form', 'portal-booking-form');
    const makeField = (label, control) => {
        const field = element('label');
        field.append(element('span', '', label), control);
        form.append(field);
    };
    const nextDate = element('input'); nextDate.type = 'date'; nextDate.required = true;
    nextDate.value = oldDate;
    const days = hotel ? data.hotelDays : data.days;
    nextDate.min = days[0]?.date || oldDate;
    nextDate.max = days[days.length - 1]?.date || oldDate;
    makeField(hotel ? 'New check-in date' : 'New appointment date', nextDate);
    const nextTime = element('select'); nextTime.required = true;
    for (const slot of ['09:00', '10:00', '11:00', '13:00', '14:00']) {
        const option = element('option', '', slot); option.value = slot; nextTime.append(option);
    }
    nextTime.value = oldTime;
    makeField('New time (Philippine time)', nextTime);
    const checkout = element('input'); checkout.type = 'date'; checkout.required = hotel;
    if (hotel) {
        checkout.value = metadata?.checkoutDate || '';
        makeField('New check-out date', checkout);
    }
    const feedback = element('p', 'portal-help', 'Your original booking stays confirmed if the new schedule is unavailable.');
    feedback.setAttribute('role', 'status');
    const submit = element('button', 'primary', 'Confirm new schedule'); submit.type = 'submit';
    const cancel = portalButton('Keep current booking', () => dialog.close());
    form.append(feedback, submit, cancel);
    dialog.append(title, element('p', '', pet + ' · ' + (hotel ? 'Pet Hotel' : service) + ' · ' + id), form);
    portal.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (saving) return;
        saving = true; submit.disabled = true; cancel.disabled = true;
        feedback.textContent = 'Checking availability...';
        try {
            const result = await request('customer_book', {booking: {
                pet, service, date: nextDate.value, time: nextTime.value,
                checkoutDate: hotel ? checkout.value : '', rescheduleRef: id,
                expectedDate: oldDate, expectedTime: oldTime, expectedCheckout: metadata?.checkoutDate || ''
            }});
            acceptPortal(result.portal);
            dialog.close();
            showPortalPage('history');
            notice(result.notice);
        } catch (error) { feedback.textContent = error.message; }
        finally { saving = false; submit.disabled = false; cancel.disabled = false; renderPortal(); }
    });
    dialog.showModal();
}

// Personal appointment calendar (uses only this customer's portal data).
let activityMonth = '';
let activityDay = '';
let activityFingerprint = '';
const activityDateFormat = new Intl.DateTimeFormat('en-PH', {dateStyle: 'long', timeZone: 'UTC'});
function activityToday() {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date());
    const part = key => parts.find(p => p.type === key).value;
    return part('year') + '-' + part('month') + '-' + part('day');
}
function activityTerminal(row) {
    return ['Completed', 'Cancelled', 'Cancelled - No-show', 'Rejected', 'Request expired'].includes(row[4]);
}
function activityStatus(row) {
    if (row[4] === 'Cancelled - No-show') return 'No-show';
    if (row[4] === 'Checked in') return 'Checked In';
    if (row[4] === 'Scheduled') {
        const start = new Date(row[2] + 'T' + row[3] + ':00+08:00').getTime();
        return Date.now() >= start ? 'Awaiting Check-in' : 'Confirmed';
    }
    return row[4] || 'Unknown';
}
function activityMatches(row, day) {
    if (row[2] === day) return true;
    // Cancelled/no-show reservations show on the original check-in date only.
    return row[1] === 'Pet Hotel Check-in' &&
        ['Scheduled', 'Checked in', 'Completed'].includes(row[4]) &&
        /^\d{4}-\d{2}-\d{2}$/.test(row[8]?.checkoutDate || '') &&
        day >= row[2] && day <= row[8].checkoutDate;
}
function activityTime(value) {
    const match = /^(\d{2}):(\d{2})$/.exec(value || '');
    if (!match) return value || '';
    const h = Number(match[1]);
    return (h % 12 || 12) + ':' + match[2] + (h >= 12 ? ' PM' : ' AM');
}
function activityDetails(row) {
    const hotel = row[1] === 'Pet Hotel Check-in';
    const card = element('div', 'portal-activity-event ' + (hotel ? 'hotel-event' : 'grooming-event'));
    const header = element('div', 'portal-activity-event-head');
    header.append(element('strong', '', (hotel ? 'Pet Hotel' : row[1]) + ' · ' + row[0]), element('span', 'portal-activity-status', activityStatus(row)));
    card.append(header, element('p', '', (hotel ? 'Check-in: ' : 'Appointment: ') + activityDateFormat.format(portalDateObject(row[2])) + ' · ' + activityTime(row[3])));
    if (hotel && row[8]?.checkoutDate) {
        card.append(element('p', '', 'Check-out: ' + activityDateFormat.format(portalDateObject(row[8].checkoutDate)) + (row[8].nights ? ' · ' + row[8].nights + (row[8].nights === 1 ? ' night' : ' nights') : '')));
    }
    card.append(element('p', 'portal-help', 'Reference: ' + row[6]));
    if (row[4] === 'Cancelled - No-show') card.append(element('p', 'portal-help', 'No check-in was recorded within 15 minutes.'));
    if (row[4] === 'Scheduled' && activityStatus(row) === 'Confirmed' && typeof openReschedule === 'function' && !saving && !data.pausedModules.includes('booking')) {
        card.append(portalButton('Reschedule', () => openReschedule(row)));
    }
    if (activityCanBookAgain(row)) card.append(portalButton('Book Again', () => activityBookAgain(row)));
    return card;
}
function activityCanBookAgain(row) {
    return ['Cancelled', 'Cancelled - No-show', 'Rejected', 'Request expired', 'Completed'].includes(row[4]) &&
        ['Grooming', 'Pet Hotel Check-in'].includes(row[1]) && !saving && !data.pausedModules.includes('booking') && data.pets.some(p => p.name === row[0]);
}
function activityBookAgain(row) {
    if (!activityCanBookAgain(row)) return;
    showPortalPage('booking');
    const serviceButton = [...portal.querySelectorAll('[data-booking-service]')].find(button => button.dataset.bookingService === row[1]);
    serviceButton?.click();
    bookingForm.elements.pet.value = row[0];
    resetHotelDates();
    month = bookingDays()[0]?.date.slice(0, 7) || '';
    renderPortal();
    notice('Choose a new available date and time for your pet.');
    refreshPortal();
}
function renderActivityCalendar() {
    const target = getPortal('#portal-activity-calendar');
    if (!target) return;
    const today = activityToday();
    if (!activityDay) activityDay = today;
    if (!activityMonth) activityMonth = activityDay.slice(0, 7);
    const rows = data.bookings.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row[2] || ''));
    const fingerprint = JSON.stringify([activityMonth, activityDay, today, rows.map(row => [row, activityStatus(row)]), saving, data.pausedModules, data.pets.map(p => p.name)]);
    if (fingerprint === activityFingerprint) return;
    activityFingerprint = fingerprint;
    target.replaceChildren();
    const heading = element('div', 'portal-activity-heading');
    heading.append(element('h2', '', 'My Appointment Calendar'), element('p', 'portal-help', 'Select a date to see your own appointments.'));
    const body = element('div', 'portal-activity-layout');
    const left = element('div', 'portal-activity-month');
    const nav = element('div', 'portal-calendar-header');
    const first = portalDateObject(activityMonth + '-01');
    const move = delta => {
        const next = new Date(first); next.setUTCMonth(next.getUTCMonth() + delta);
        activityMonth = next.toISOString().slice(0, 7); activityDay = activityMonth + '-01'; renderActivityCalendar();
    };
    const back = portalButton('‹', () => move(-1)); back.setAttribute('aria-label', 'Previous month');
    const next = portalButton('›', () => move(1)); next.setAttribute('aria-label', 'Next month');
    nav.append(back, element('h3', '', monthFormat.format(first)), next);
    const grid = element('div', 'portal-activity-days');
    for (const name of ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']) grid.append(element('span', 'portal-activity-weekday', name));
    for (let i=0; i<first.getUTCDay(); i++) grid.append(element('span'));
    const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1, 0);
    for (let d=1; d<=last.getUTCDate(); d++) {
        const key = activityMonth + '-' + String(d).padStart(2,'0');
        const events = rows.filter(row => activityMatches(row,key));
        const button = portalButton(String(d), () => { activityDay=key; renderActivityCalendar(); getPortal('#portal-activity-calendar button[data-date="'+key+'"]').focus(); }, 'portal-activity-day');
        button.dataset.date = key;
        button.setAttribute('aria-pressed', String(key === activityDay));
        button.setAttribute('aria-label', activityDateFormat.format(portalDateObject(key)) + ', ' + events.length + ' appointment(s)');
        if (key === today) button.classList.add('is-today');
        const dots = element('span', 'portal-activity-dots');
        if (events.some(r => !activityTerminal(r) && r[1] === 'Grooming')) dots.append(element('i','grooming-dot'));
        if (events.some(r => !activityTerminal(r) && r[1] === 'Pet Hotel Check-in')) dots.append(element('i','hotel-dot'));
        if (events.some(activityTerminal)) dots.append(element('i','history-dot'));
        button.append(dots); grid.append(button);
    }
    const legend = element('div','portal-activity-legend');
    for (const [cls,label] of [['grooming-dot','Grooming'],['hotel-dot','Pet Hotel'],['history-dot','Past / closed']]) {
        const item = element('span'); item.append(element('i',cls),document.createTextNode(label)); legend.append(item);
    }
    left.append(nav,grid,legend,portalButton('Today',()=>{activityDay=activityToday();activityMonth=activityDay.slice(0,7);renderActivityCalendar();}));
    const detail = element('div','portal-activity-detail');
    detail.append(element('h3','',activityDateFormat.format(portalDateObject(activityDay))));
    const events = rows.filter(row=>activityMatches(row,activityDay)).sort((a,b)=>a[3].localeCompare(b[3]));
    for (const row of events) detail.append(activityDetails(row));
    if (!events.length) detail.append(element('p','portal-help','You have no appointments on this date.'));
    body.append(left,detail); target.append(heading,body);
}

// Lists the signed-in customer’s pickup orders and appointment statuses.
function renderHistory() {
    const orders = getPortal('#portal-orders');
    const appointments = getPortal('#portal-appointments');
    orders.replaceChildren();
    appointments.replaceChildren();
    for (const order of [...data.orders].reverse()) {
        const card = element('div', 'portal-history-row');
        card.append(element('strong', '', order.id + ' · ' + order.status), element('p', '', portalDate.format(new Date(order.created)) + ' · ' + formatMoney(order.total)),
            element('p', '', order.items.map(item => item.quantity + ' × ' + item.name).join(', ')));
        const receiptButton = portalButton('View Receipt', () => viewOrderReceipt(order), 'filter portal-receipt-button');
        receiptButton.setAttribute('aria-label', 'View receipt for ' + order.id);
        card.append(receiptButton);
        orders.append(card);
    }
    renderActivityCalendar();
    const upcoming = element('div', 'portal-activity-group');
    const past = element('div', 'portal-activity-group');
    upcoming.append(element('h3', '', 'Upcoming & active'));
    past.append(element('h3', '', 'Past & closed'));
    appointments.append(upcoming, past);
    const sortedBookings = [...data.bookings].sort((a,b) => (a[2]+' '+a[3]).localeCompare(b[2]+' '+b[3]));
    const orderedBookings = [...sortedBookings.filter(row=>!activityTerminal(row)), ...sortedBookings.filter(activityTerminal).reverse()];
    for (const booking of orderedBookings) {
        const appointments = activityTerminal(booking) ? past : upcoming;
        const [pet, service, when, slot, status, , id, , metadata] = booking;
        const card = element('div', 'portal-history-row');
        const isHotel = service === 'Pet Hotel Check-in';
        const displayStatus = activityStatus(booking);
        card.append(element('strong', '', (isHotel ? 'Pet Hotel' : service) + ' · ' + pet),
            element('p', '', (isHotel ? 'Check-in: ' : '') + dayFormat.format(portalDateObject(when)) + ' · ' + slot + ' · ' + displayStatus));
        if (isHotel && metadata?.checkoutDate) {
            card.append(element('p', '', 'Check-out: ' + dayFormat.format(portalDateObject(metadata.checkoutDate)) + ' · ' + metadata.nights + (metadata.nights === 1 ? ' night' : ' nights')));
        }
        if (status === 'Cancelled - No-show') card.append(element('p', 'portal-help', 'No check-in was recorded within 15 minutes.'));
        if (activityCanBookAgain(booking)) card.append(portalButton('Book Again', () => activityBookAgain(booking)));
        card.append(element('p', '', id));
        if (status === 'Scheduled' && new Date(when + 'T' + slot + ':00+08:00').getTime() > Date.now() && !data.pausedModules.includes('booking')) {
            const button = portalButton('Reschedule', () => openReschedule(booking));
            button.disabled = saving;
            card.append(button);
        }
        appointments.append(card);
    }
    if (!orders.children.length) orders.append(element('p', 'portal-help', 'No orders yet.'));
    if (upcoming.children.length === 1) upcoming.append(element('p', 'portal-help', 'No upcoming appointments.'));
    if (past.children.length === 1) past.append(element('p', 'portal-help', 'No past appointments.'));
}

// Presents the saved pet photo, species, breed and markings in either Pet Management or the appointment form.
function registeredPetCard(pet) {
    const card = element('article', 'portal-registered-pet');
    if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(pet.photo)) {
        const picture = element('img');
        picture.src = pet.photo;
        picture.alt = 'Photo of ' + pet.name;
        card.append(picture);
    }

    const details = element('div');
    details.append(element('strong', '', pet.name));

    for (const [label, value] of [
        ['Species', pet.species],
        ['Breed', pet.breed],
        ['Marking', pet.marking],
        ['Owner Email', pet.notificationMethod === 'sms' ? '' : pet.ownerEmail],
        ['Owner Mobile', pet.notificationMethod === 'sms' ? pet.ownerPhone : ''],
        ['Notifications', (pet.notificationMethod === 'sms' ? 'SMS' : 'Email') + (pet.notificationVerified ? ' (verified)' : ' (verification pending)')]
    ]) {
        if (value) details.append(element('p', '', label + ': ' + value));
    }

    card.append(details);
    return card;
}

// Displays saved pets for the signed-in customer and an empty state when none exist.
function renderRegisteredPets() {
    const list = getPortal('#portal-registered-pets');
    list.replaceChildren(...data.pets.map(pet => {
        const card = registeredPetCard(pet);
        if (pet.notificationMethod === 'sms' && !pet.notificationVerified && pet.ownerPhone) {
            card.append(portalButton('Send SMS code', async () => {
                if (saving || emailOtpBusy) return;
                emailOtpBusy = true;
                try { const result = await request('customer_sms_otp', {contact: {phone: pet.ownerPhone}}); notice(result.notice); }
                catch (error) { notice(error.message, true); } finally { emailOtpBusy = false; }
            }));
            card.append(portalButton('Verify saved mobile', async () => {
                if (saving || emailOtpBusy) return;
                const code = window.prompt('Enter the 6-digit SMS code:');
                if (code === null) return;
                if (!/^[0-9]{6}$/.test(code.trim())) { notice('Enter a valid 6-digit code.', true); return; }
                await savePortal('customer_verify_pet_sms', {contact: {pet: pet.name, code: code.trim()}}, () => {}, 'pets');
            }));
        }
        if (pet.notificationMethod !== 'sms' && !pet.notificationVerified && /^[^\s@]+@gmail\.com$/i.test(pet.ownerEmail || '')) {
            card.append(portalButton('Send email code', async () => {
                if (saving || emailOtpBusy) return;
                emailOtpBusy = true;
                try {
                    const sent = await request('customer_email_otp', {contact: {email: pet.ownerEmail}});
                    notice(sent.notice);
                } catch (error) { notice(error.message, true); }
                finally { emailOtpBusy = false; }
            }));
            card.append(portalButton('Verify saved email', async () => {
                if (saving || emailOtpBusy) return;
                const code = window.prompt('Enter the 6-digit code sent to your saved Gmail:');
                if (code === null) return;
                if (!/^[0-9]{6}$/.test(code.trim())) { notice('Enter a valid 6-digit code.', true); return; }
                await savePortal('customer_verify_pet_email', {contact: {pet: pet.name, code: code.trim()}}, () => {}, 'pets');
            }));
        }
        return card;
    }));
    if (!data.pets.length) list.append(element('p', 'portal-help', 'No pets registered yet.'));
}

// Shows the selected pet’s saved details and avoids reannouncing an unchanged card during polling.
function renderBookingPetDetails() {
    const pet = data.pets.find(item => item.name === bookingForm.elements.pet.value);
    const details = getPortal('#booking-pet-details');
    details.hidden = !pet;
    if (pet === displayedBookingPet || (pet && displayedBookingPet &&
        ['name', 'species', 'breed', 'marking', 'photo', 'ownerEmail', 'ownerPhone', 'notificationMethod', 'notificationVerified'].every(key => pet[key] === displayedBookingPet[key]))) return;
    displayedBookingPet = pet;
    details.replaceChildren(...(pet ? [registeredPetCard(pet)] : []));
}

// Fills the appointment dropdown from the customer’s saved pets and keeps a valid selection after refresh.
function renderBookingPets() {
    const select = bookingForm.elements.pet;
    const names = data.pets.map(pet => pet.name);
    const selected = select.value;
    if (select.options.length !== names.length + 1 || names.some((name, index) => select.options[index + 1].value !== name)) {
        select.replaceChildren(new Option('Choose your pet', ''), ...names.map(name => new Option(name, name)));
        select.value = names.includes(selected) ? selected : '';
    }
    select.disabled = !names.length;
    if (isHotelBooking() && !select.value) resetHotelDates();
    getPortal('#booking-pet-help').hidden = Boolean(names.length);
    renderBookingPetDetails();
}

// Stores the latest server response and clears an appointment date or time if it is no longer available.
function acceptPortal(portalData) {
    data = portalData;
    const days = bookingDays();
    const firstMonth = days[0]?.date.slice(0, 7) ?? '';
    const lastMonth = (isHotelBooking() ? data.hotelMaxCheckoutDate || days.at(-1)?.date : days.at(-1)?.date)?.slice(0, 7) ?? '';
    if (!month || month < firstMonth || month > lastMonth) month = firstMonth;
    const day = days.find(day => day.date === date);
    if (!day?.slots.some(slot => slot.available)) resetHotelDates();
    if (isHotelBooking() && date && hotelRangeEnd() && !hotelNightsAvailable(
        data.hotelDays ?? [], date, hotelRangeEnd(), data.hotelMaxCheckoutDate, Number(data.hotelCapacity))) {
        getPortal('#portal-hotel-checkout').value = '';
    }
    if (!date || !day.slots.some(slot => slot.time === time && slot.available)) time = '';
}

// Updates the unread badge and inbox rows, skipping unchanged message lists during polling.
function renderNotifications() {
    const notices = data.bookingNotices ?? [];
    const unread = notices.filter(item => !item.read).length;
    const badge = getPortal('#portal-notification-count');
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? '99+' : String(unread);
    notificationInbox.querySelector('summary').setAttribute('aria-label', unread
        ? 'Appointment notifications, ' + unread + ' unread' : 'Appointment notifications');
    markNotificationsRead.disabled = !unread || markingNotifications;
    const fingerprint = JSON.stringify(notices);
    if (fingerprint === renderedNotificationList) return;
    renderedNotificationList = fingerprint;
    const list = getPortal('#portal-booking-notice-list');
    list.replaceChildren(...notices.map(item => {
        const row = element('li', item.read ? '' : 'notification-unread');
        row.append(element('p', '', item.message));
        if (item.sentAt) {
            const timestamp = element('time', '', notificationTime.format(new Date(item.sentAt)));
            timestamp.dateTime = item.sentAt;
            row.append(timestamp);
        }
        return row;
    }));
    if (!notices.length) list.append(element('li', 'portal-help', 'No notifications yet.'));
}

// Renders the active customer tab and shows maintenance feedback for paused booking or pickup features.
function renderPortal() {

    renderNotifications();
    const bookingPaused = data.pausedModules.includes('booking');
    getPortal('#portal-shop').hidden = activePage !== 'shop';
    getPortal('#portal-pet-management').hidden = activePage !== 'pets';
    getPortal('#portal-history').hidden = activePage !== 'history';
    getPortal('#portal-booking').hidden = activePage !== 'booking' || bookingPaused;
    getPortal('#portal-booking-maintenance').hidden = activePage !== 'booking' || !bookingPaused;
    if (activePage === 'shop') renderShop();
    if (activePage === 'booking' && !bookingPaused) {
        renderBookingPets();
        renderCalendar();
        renderSlots();
    }
    if (activePage === 'history') renderHistory();
    if (activePage === 'pets') renderRegisteredPets();
}

// Fetches current portal data without overlapping an active refresh or save. Pet photos are requested on relevant tabs.
async function refreshPortal() {
    const editingQuantity = () => document.activeElement?.matches('#portal-cart-lines .cart-quantity');
    if (loading || saving || markingNotifications || editingQuantity()) return;
    loading = true;
    try {
        const result = await request('customer_read', { includePetPhotos: activePage === 'pets' || activePage === 'booking' });
        if (editingQuantity()) return;
        acceptPortal(result.portal);
        renderPortal();
    } catch (error) {
        notice(error.message, true);
    } finally { loading = false; }
}

const notificationTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
// Send the currently unread IDs. The server verifies that each ID belongs to this customer.
markNotificationsRead.addEventListener('click', async () => {
    if (markingNotifications) return;
    const ids = new Set((data.bookingNotices ?? []).filter(item => !item.read).map(item => item.id));
    if (!ids.size) return;
    markingNotifications = true;
    const status = getPortal('#portal-notification-status');
    status.textContent = '';
    renderNotifications();
    try {
        await request('customer_read_notifications', { notifications: [...ids] });
        for (const item of data.bookingNotices ?? []) {
            if (ids.has(item.id)) item.read = true;
        }
        status.textContent = 'Marked as read.';
    } catch (error) {
        status.textContent = error.message;
    } finally {
        markingNotifications = false;
        renderNotifications();
    }
});
document.addEventListener('click', event => {
    if (notificationInbox.open && !notificationInbox.contains(event.target)) notificationInbox.open = false;
});
notificationInbox.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !notificationInbox.open) return;
    event.preventDefault();
    notificationInbox.open = false;
    notificationInbox.querySelector('summary').focus();
});

for (const button of portal.querySelectorAll('[data-portal-page]')) {
    button.addEventListener('click', () => {
        notice('');
        showPortalPage(button.dataset.portalPage);
        refreshPortal();
    });
}
for (const id of ['#portal-refresh', '#refresh-activity']) getPortal(id).addEventListener('click', refreshPortal);
getPortal('#portal-search').addEventListener('input', renderShopCatalog);

getPortal('#portal-category-filter').addEventListener('change', renderShopCatalog);
// Switch booking service
for (const button of portal.querySelectorAll(
    '[data-booking-service]'
)) {

    button.addEventListener('click', () => {

        if (saving) return;

        const service =
            button.dataset.bookingService;

        const isHotel =
            service === 'Pet Hotel Check-in';

        bookingForm.elements.service.value =
            service;

        for (const option of portal.querySelectorAll(
            '[data-booking-service]'
        )) {

            option.setAttribute(
                'aria-pressed',
                option === button ? 'true' : 'false'
            );
        }

        getPortal('#booking-form-title').textContent =
            isHotel
                ? 'Pet Hotel Reservation'
                : 'Grooming Appointment';

        getPortal('#portal-hotel-fields').hidden =
            !isHotel;

        getPortal('#booking-calendar-help').textContent =
            isHotel
                ? 'Choose your preferred check-in date.'
                : 'Choose an available appointment date.';

        getPortal('#portal-book').textContent =
            isHotel
                ? 'Book Pet Hotel'
                : 'Book Grooming';

        // Reset schedule
        date = '';
        time = '';

        getPortal('#portal-hotel-checkout').value = '';

        notice('');
        const days = bookingDays();
        const last = (isHotel ? data.hotelMaxCheckoutDate || days.at(-1)?.date : days.at(-1)?.date)?.slice(0, 7);
        if (last && month > last) month = last;

        renderCalendar();
        renderSlots();
        updateBookingSubmit();
    });
}

// Set up the calendar-controlled date range.
setupHotelRange();
    
getPortal('#month-back').addEventListener('click', () => { month = monthOffset(-1); renderCalendar(); });
getPortal('#month-next').addEventListener('click', () => { month = monthOffset(1); renderCalendar(); });
bookingForm.elements.pet.addEventListener('change', () => {
    renderBookingPetDetails();
    if (isHotelBooking()) {
        resetHotelDates();
        renderCalendar();
        renderSlots();
    } else {
        updateBookingSubmit();
    }
});

// Creates an idempotency token so retrying the same pickup reservation does not reserve stock again.
function freshCheckoutId() {
    return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

// Sends a portal write, runs its success handler and refreshes the customer’s data after the server responds.
async function savePortal(action, fields, onSuccess, successPage = 'history') {
    if (saving) return;
    saving = true;
    notice('');
    renderPortal();
    try {
        const result = await request(action, fields);
        acceptPortal(result.portal);
        onSuccess();
        showPortalPage(successPage);
        notice(result.notice);
    } catch (error) {
        notice(error.message, true);
    } finally {
        saving = false;
        renderPortal();
        refreshPortal();
    }
}

getPortal('#portal-order').addEventListener('click', () => {
    const lines = [...cart].map(([id, quantity]) => [id, quantity, priceCents(data.products.find(item => item.id === id)?.price)]);
    checkoutId ||= freshCheckoutId();
    savePortal('customer_order', { cart: { checkout: checkoutId, lines } }, () => {
        cart.clear();
        checkoutId = '';
    });
});

// Submit the selected service
bookingForm.addEventListener('submit', event => {
    event.preventDefault();
    updateBookingSubmit();
    if (saving || getPortal('#portal-book').disabled) return;
    const values = new FormData(bookingForm);
    const booking = {
        date,
        time,
        service: values.get('service'),
        pet: values.get('pet')
    };
    if (isHotelBooking()) booking.checkoutDate = getPortal('#portal-hotel-checkout').value;
    savePortal('customer_book', { booking }, () => {
        date = '';
        time = '';
        bookingForm.elements.pet.value = '';
        getPortal('#portal-hotel-checkout').value = '';
    });
});

// Pet registration and compact notification preference
let emailOtpBusy = false;
const emailOtpButton = getPortal('#pet-send-email-otp');
emailOtpButton.addEventListener('click', async () => {
    if (emailOtpBusy || saving) return;
    const sms = petForm.elements.notification_method.value === 'sms';
    const email = petForm.elements.owner_email.value.trim();
    const phone = petForm.elements.owner_phone.value.replace(/[\s-]+/g, '');
    if (sms ? !/^(?:\+63|63|0)?9[0-9]{9}$/.test(phone) : !/^[^\s@]+@gmail\.com$/i.test(email)) { notice(sms ? 'Enter a valid Philippine mobile number.' : 'Please enter a valid Gmail address.', true); return; }
    emailOtpBusy = true;
    emailOtpButton.disabled = true;
    petForm.elements.email_otp.value = '';
    try {
        const result = await request(sms ? 'customer_sms_otp' : 'customer_email_otp', {contact: sms ? {phone} : {email}});
        notice(result.notice);
        petForm.elements.email_otp.focus();
    } catch (error) { notice(error.message, true); }
    finally { emailOtpBusy = false; emailOtpButton.disabled = false; }
});
petForm.elements.owner_email.addEventListener('input', () => { petForm.elements.email_otp.value = ''; });
petForm.elements.owner_phone.addEventListener('input', () => { petForm.elements.email_otp.value = ''; });
function syncPetNotificationFields() {
    const sms = petForm.elements.notification_method.value === 'sms';
    const email = petForm.elements.owner_email;
    const phone = petForm.elements.owner_phone;
    getPortal('#pet-email-field').hidden = sms;
    getPortal('#pet-sms-field').hidden = !sms;
    email.disabled = sms;
    email.required = !sms;
    phone.disabled = !sms;
    phone.required = sms;
    getPortal('#pet-email-otp').hidden = false;
    petForm.elements.email_otp.disabled = false;
    petForm.elements.email_otp.required = true;
    getPortal('#pet-code-label').textContent = sms ? 'SMS verification code' : 'Email verification code';
    getPortal('#pet-contact-help').textContent = sms ? 'Verify your mobile number before registering your pet.' : 'Verify your Gmail before registering your pet.';
}
petForm.addEventListener('change', event => {
    if (event.target.name === 'notification_method') { petForm.elements.email_otp.value = ''; syncPetNotificationFields(); }
});
petForm.addEventListener('reset', () => queueMicrotask(syncPetNotificationFields));
syncPetNotificationFields();

petForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = petForm.querySelector('button[type="submit"]');
    if (button.disabled || saving || emailOtpBusy) return;
    const values = new FormData(petForm);
    const [name, breed, marking] = ['name', 'breed', 'marking'].map(key => String(values.get(key) ?? '').trim());
    const notificationMethod = values.get('notification_method');
    const ownerEmail = String(values.get('owner_email') ?? '').trim();
    const ownerPhone = String(values.get('owner_phone') ?? '').replace(/[\s-]+/g, '');
    if (!name || !breed || !marking) {
        notice('Enter a pet name, breed, and marking.', true);
        return;
    }
    if (!['email', 'sms'].includes(notificationMethod)) {
        notice('Choose Email or SMS.', true);
        return;
    }
    if (notificationMethod === 'email' && !/^[^\s@]+@gmail\.com$/i.test(ownerEmail)) {
        notice('Please enter a valid Gmail address.', true);
        return;
    }
    if (notificationMethod === 'sms' && !/^(?:\+63|63|0)?9[0-9]{9}$/.test(ownerPhone)) {
        notice('Enter a valid Philippine mobile number.', true);
        return;
    }
    button.disabled = true;
    notice('');
    try {
        const photo = await prepareRecordPhoto(values.get('photo'));
        await savePortal('customer_register_pet', {
            pet: {name, species: values.get('species'), breed, marking, photo,
                notificationMethod, ownerEmail, ownerPhone, emailOtp: String(values.get('email_otp') ?? '').trim()}
        }, () => { petForm.reset(); syncPetNotificationFields(); }, 'pets');
    } catch (error) {
        notice(error.message || 'Choose a readable picture of your pet.', true);
    } finally {
        button.disabled = false;
    }
});

// Load customer data
renderPortal();
refreshPortal();

// Refresh while the tab is visible
setInterval(() => {
    if (!document.hidden) refreshPortal();
}, 10000);

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshPortal();
});
