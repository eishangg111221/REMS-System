<?php
declare(strict_types=1);

// Validate product categories
function validateShopCategories(array $data, array &$shop): void
{
    $key = 'Product Categories';

    $defaults = [
        'Grooming',
        'Pet Food',
        'Accessories',
        'Toys',
        'Hygiene',
        'Others'
    ];

    $previous = $data['shop']['records'][$key] ?? [];

    // Retain saved categories
    $categories = $shop['records'][$key] ?? $previous;

    if (
        !is_array($categories) ||
        !array_is_list($categories) ||
        count($categories) > 200
    ) {
        authResponse(422, 'Invalid product categories.');
    }

    $used = [];

    // Existing categories
    foreach ($defaults as $category) {
        $used[strtolower($category)] = true;
    }

    foreach ($data['shop']['products'] ?? [] as $product) {
        if (is_string($product[1] ?? null)) {
            $used[strtolower(trim($product[1]))] = true;
        }
    }

    $validated = [];
    $seen = [];

    foreach ($categories as $category) {

        // Validate category name
        if (!is_string($category)) {
            authResponse(422, 'Invalid category name.');
        }

        $category = trim($category);

        if (
            !preg_match(
                "~\A[A-Za-z0-9][A-Za-z0-9 &()/'.,_-]{0,59}\z~",
                $category
            )
        ) {
            authResponse(
                422,
                'Enter a valid category name with up to 60 characters.'
            );
        }

        $normalized = strtolower($category);

        // Check duplicate
        if (
            isset($seen[$normalized]) ||
            (
                isset($used[$normalized]) &&
                !in_array($category, $previous, true)
            )
        ) {
            authResponse(409, 'That category already exists.');
        }

        $seen[$normalized] = true;
        $validated[] = $category;
    }

    // Protect existing categories
    foreach ($previous as $category) {
        if (!in_array($category, $validated, true)) {
            authResponse(409, 'Existing categories cannot be removed.');
        }
    }

    // Check maintenance
    if ($validated !== $previous) {
        requireModuleOnline($data, 'inventory');
    }

    // Save categories
    $shop['records'][$key] = $validated;
}