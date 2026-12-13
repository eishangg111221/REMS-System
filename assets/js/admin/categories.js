// Product Categories
(() => {
    const categoryKey = 'Product Categories';

    const defaultCategories = [
        'Grooming',
        'Pet Food',
        'Accessories',
        'Toys',
        'Hygiene',
        'Others'
    ];

    const addButton = document.querySelector('#add-category');
    const dialog = document.querySelector('#category-dialog');
    const form = document.querySelector('#category-form');
    const errorMessage = document.querySelector('#category-error');
    const saveButton = document.querySelector('#save-category');

    // Get all categories
    function getCategories() {
        const saved = records[categoryKey] ?? [];

        const all = [
            ...defaultCategories,
            ...saved,
            ...products.map(product => product[1])
        ];

        const unique = new Map();

        for (const name of all) {
            if (typeof name !== 'string' || !name.trim()) {
                continue;
            }

            const value = name.trim();
            const key = value.toLowerCase();

            if (!unique.has(key)) {
                unique.set(key, value);
            }
        }

        return [...unique.values()].sort(
            (a, b) => a.localeCompare(b)
        );
    }

    // Update category dropdowns
    function updateCategoryOptions() {
        const categories = getCategories();

        const inventoryCategory =
            document.querySelector('#category');

        const productCategory =
            document.querySelector('#product-form select[name="category"]');

        if (inventoryCategory) {
            const selected = inventoryCategory.value;

            inventoryCategory.replaceChildren(
                new Option('All Categories', ''),
                ...categories.map(name => new Option(name, name))
            );

            inventoryCategory.value =
                categories.includes(selected) ? selected : '';
        }

        if (productCategory) {
            const selected = productCategory.value;

            productCategory.replaceChildren(
                ...categories.map(name => new Option(name, name))
            );

            if (categories.includes(selected)) {
                productCategory.value = selected;
            }
        }
    }

    // Sync categories
    document.addEventListener('rems:shop-updated', () => {
        updateCategoryOptions();

        if (addButton) {
            const paused = JSON.parse(
                admin.dataset.pausedModules || '[]'
            );

            addButton.disabled =
                shopRevision === null ||
                paused.includes('inventory');
        }
    });

    // Admin only
    if (
        admin.dataset.role !== 'admin' ||
        !addButton ||
        !dialog ||
        !form ||
        !errorMessage ||
        !saveButton
    ) {
        return;
    }

    const closeButton = dialog.querySelector('.close');

    // Open dialog
    addButton.addEventListener('click', () => {
        form.reset();
        errorMessage.textContent = '';
        dialog.showModal();
    });

    // Prevent closing habang nagsa-save
    dialog.addEventListener('cancel', event => {
        if (saveButton.disabled) {
            event.preventDefault();
        }
    });

    // Save Category
    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (saveButton.disabled) return;

        errorMessage.textContent = '';

        const name = form.elements.categoryName.value.trim();

        // Validate category name
        if (!/^[A-Za-z0-9][A-Za-z0-9 &()/'.,_-]{0,59}$/.test(name)) {
            errorMessage.textContent =
                'Enter a valid category name with up to 60 characters.';
            return;
        }

        // Check duplicate
        const exists = getCategories().some(category =>
            category.toLowerCase() === name.toLowerCase()
        );

        if (exists) {
            errorMessage.textContent =
                'That category already exists.';
            return;
        }

        const nextRecords = {
            ...records,
            [categoryKey]: [
                ...(records[categoryKey] ?? []),
                name
            ]
        };

        saveButton.disabled = true;
        closeButton.disabled = true;
        saveButton.textContent = 'Saving...';

        try {
            // Save sa database
            await storeShop(products, nextRecords);

            updateCategoryOptions();

            form.reset();
            dialog.close();

            renderProducts();

            inventoryMessage.textContent =
                'Category "' + name + '" added successfully.';

        } catch (error) {
            errorMessage.textContent = error.message;

        } finally {
            saveButton.disabled = false;
            closeButton.disabled = false;
            saveButton.textContent = 'Save Category';
        }
    });
})();