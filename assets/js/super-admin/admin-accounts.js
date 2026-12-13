// Add Admin
(() => {
    const openButton = document.querySelector('#open-admin-account');
    const dialog = document.querySelector('#admin-account-dialog');
    const form = document.querySelector('#admin-account-form');
    const errorMessage = document.querySelector('#admin-account-error');
    const successMessage = document.querySelector('#admin-account-message');

    if (!openButton || !dialog || !form || !errorMessage || !successMessage) {
        return;
    }

    const closeButton = dialog.querySelector('.close');
    const submitButton = form.querySelector('button[type="submit"]');

    // Open dialog
    openButton.addEventListener('click', () => {
        form.reset();
        errorMessage.textContent = '';
        successMessage.textContent = '';
        dialog.showModal();
    });

    // Close dialog
    closeButton.addEventListener('click', () => {
        if (!submitButton.disabled) {
            dialog.close();
            form.reset();
            errorMessage.textContent = '';
        }
    });

    // Prevent closing habang nagsa-save
    dialog.addEventListener('cancel', (event) => {
        if (submitButton.disabled) {
            event.preventDefault();
        }
    });

    // Create Admin
    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        if (submitButton.disabled) return;

        errorMessage.textContent = '';
        successMessage.textContent = '';

        const username = form.elements.username.value.trim();
        const password = form.elements.password.value;
        const confirmation = form.elements.confirmation.value;

        // Validate username
        if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
            errorMessage.textContent = 'Enter a valid username with 3-32 characters.';
            return;
        }

        // Validate password
        if (password.length < 12) {
            errorMessage.textContent = 'Password must have at least 12 characters.';
            return;
        }

        if (new TextEncoder().encode(password).length > 72) {
            errorMessage.textContent = 'Password must not exceed 72 bytes.';
            return;
        }

        // Check if match ang passwords
        if (password !== confirmation) {
            errorMessage.textContent = 'Passwords do not match.';
            return;
        }

        submitButton.disabled = true;
        closeButton.disabled = true;
        submitButton.textContent = 'Creating Account...';

        try {
            const data = new FormData(form);

            data.set('username', username);

            const response = await fetch(location.pathname, {
                method: 'POST',
                body: data,
                headers: {
                    Accept: 'application/json'
                }
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message || 'Unable to create Admin account.'
                );
            }

            // Success
            form.reset();
            dialog.close();

            successMessage.textContent =
                result.message || 'Admin account created successfully.';

            successMessage.style.color = 'green';

            // Refresh Admin list
            window.location.reload();

        } catch (error) {
            errorMessage.textContent = error.message;
            errorMessage.style.color = 'red';

        } finally {
            submitButton.disabled = false;
            closeButton.disabled = false;
            submitButton.textContent = 'Create Admin Account';
        }
    });
})();