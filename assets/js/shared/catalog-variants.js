/* Shared catalog grouping for Staff POS and Customer Shop. */

// Get Manila date
function catalogToday() {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());

    const get = type =>
        parts.find(part => part.type === type).value;

    return `${get('year')}-${get('month')}-${get('day')}`;
}

// Check expired product
function catalogIsExpired(variant) {
    const expiry = variant.expiryDate ?? '';

    return expiry !== '' && expiry < catalogToday();
}

// Format expiration date
function catalogExpiryLabel(expiry) {
    if (!expiry) return '';

    const date = new Date(expiry + 'T00:00:00+08:00');

    if (!Number.isFinite(date.getTime())) return '';

    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'Asia/Manila'
    });
}

// Sort by nearest expiration date
function sortCatalogBatches(options) {
    return [...options].sort((a, b) => {

        const expiryA = a.expiryDate || '9999-12-31';
        const expiryB = b.expiryDate || '9999-12-31';

        return expiryA.localeCompare(expiryB);
    });
}

// Label for each unit and batch
function catalogBatchLabel(variant) {
    const unit = variant.unit || 'Standard';
    const expiry = catalogExpiryLabel(variant.expiryDate);

    let label = unit;

    if (expiry) {
        label += ' — Expiry: ' + expiry;
    }

    if (catalogIsExpired(variant)) {
        label += ' (Expired)';
    } else if (variant.stock <= 0) {
        label += ' (Out of Stock)';
    }

    return label;
}

// Group products
function groupCatalogVariants(variants, matches, selections) {

    const groups = new Map();

    for (const variant of variants) {

        const key = JSON.stringify([
            variant.name.trim().toLowerCase(),
            variant.category.trim().toLowerCase()
        ]);

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key).push(variant);
    }

    const visible = [];

    for (const [key, options] of groups) {

        const sortedOptions = sortCatalogBatches(options);

        const matching = sortedOptions.filter(matches);

        if (!matching.length) continue;

        // Available and not expired
        const available = matching.filter(variant =>
            variant.stock > 0 &&
            !catalogIsExpired(variant)
        );

        // Select available batch with nearest expiry
        const selected =
            available.find(variant =>
                variant.id === selections.get(key)
            ) ??
            available[0] ??
            matching[0];

        visible.push({
            key,
            options: sortedOptions,
            selected
        });
    }

    return visible;
}

// Create product card
function catalogVariantCard(group, {
    selections,
    formatPrice,
    picture,
    stockText,
    canAdd,
    addVariant
}) {

    const card = document.createElement('article');

    card.className = 'catalog-item';

    const info = document.createElement('div');

    info.className = 'catalog-info';

    const title = document.createElement('h2');

    title.textContent = group.selected.name;

    const price = document.createElement('strong');

    const stock = document.createElement('span');

    const expiryText = document.createElement('small');

    expiryText.style.cssText = `
        display: block;
        font-size: 11px;
        font-weight: 500;
        margin: 4px 0;
    `;

    const add = document.createElement('button');

    add.type = 'button';

    add.className = 'add-to-cart';

    add.textContent = '+';

    let variant = group.selected;

    let image = picture(variant);

    card.append(image, info);

    info.append(title);

    // Update selected product details
    function updateDetails() {

        const expired = catalogIsExpired(variant);

        price.textContent = formatPrice(variant.price);

        // Expiration date
        const expiry = catalogExpiryLabel(
            variant.expiryDate
        );

        expiryText.hidden = !expiry;

        expiryText.textContent = expired
            ? 'Expired: ' + expiry
            : 'Expiry: ' + expiry;

        expiryText.style.color = expired
            ? '#dc2626'
            : '#827166';

        // Stock status
        if (expired) {

            stock.textContent = 'Expired Product';

            stock.className = 'stock-warning';

            stock.style.color = '#dc2626';

        } else {

            stock.textContent = stockText(
                variant.stock
            );

            stock.className =
                !variant.stock || variant.lowStock
                    ? 'stock-warning'
                    : 'stock-ready';

            stock.style.color = '';
        }

        // Product ID
        add.dataset.productId = variant.id;

        add.setAttribute(
            'aria-label',
            'Add ' + variant.label + ' to cart'
        );

        // Prevent expired stock from being added
        add.disabled =
            expired ||
            variant.stock <= 0 ||
            !canAdd(variant);
    }

    // Unit and batch selection
    if (group.options.length > 1) {

        const picker = document.createElement('label');

        picker.className = 'retail-select-picker';

        const label = document.createElement('span');

        const hasBatches = group.options.some(
            (option, index, options) =>
                options.some((other, otherIndex) =>
                    index !== otherIndex &&
                    option.unit === other.unit &&
                    option.expiryDate !== other.expiryDate
                )
        );

        label.textContent = hasBatches
            ? 'Unit / Batch'
            : 'Unit';

        const unit = document.createElement('select');

        unit.setAttribute(
            'aria-label',
            'Unit and batch for ' + variant.name
        );

        // Display units and expiration dates
        const choices = group.options.map(option => {

            const choice = new Option(
                catalogBatchLabel(option),
                option.id
            );

            return choice;
        });

        unit.replaceChildren(...choices);

        unit.value = variant.id;

        unit.addEventListener('change', () => {

            const selected = group.options.find(
                option => option.id === unit.value
            );

            if (!selected) return;

            variant = selected;

            selections.set(
                group.key,
                variant.id
            );

            const nextImage = picture(variant);

            image.replaceWith(nextImage);

            image = nextImage;

            updateDetails();
        });

        picker.append(label, unit);

        info.append(picker);

    } else if (variant.unit) {

        const unit = document.createElement('span');

        unit.className = 'catalog-unit-label';

        unit.textContent = variant.unit;

        info.append(unit);
    }

    // Add to cart
    add.addEventListener('click', () => {

        if (
            catalogIsExpired(variant) ||
            variant.stock <= 0 ||
            !canAdd(variant)
        ) {
            return;
        }

        addVariant(variant.id);
    });

    info.append(
        expiryText,
        price,
        stock,
        add
    );

    updateDetails();

    return card;
}