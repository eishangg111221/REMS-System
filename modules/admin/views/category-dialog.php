<?php
// Add Category
if (empty($isAdmin)) {
    return;
}
?>

<button
    type="button"
    class="primary"
    id="add-category"
    disabled>
    ＋ Add Category
</button>

<dialog id="category-dialog" aria-labelledby="category-title">

    <button type="button" class="close" aria-label="Close">
        ×
    </button>

    <h2 id="category-title">Add Category</h2>

    <form id="category-form">

        <label>
            Category Name
            <input
                type="text"
                name="categoryName"
                placeholder="Enter category name"
                maxlength="60"
                autocomplete="off"
                required>
        </label>

        <p
            id="category-error"
            class="retail-message"
            role="alert">
        </p>

        <button
            type="submit"
            class="primary"
            id="save-category">
            Save Category
        </button>

    </form>

</dialog>