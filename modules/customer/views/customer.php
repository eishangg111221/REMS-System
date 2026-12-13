<?php
// Customer portal template for shopping, appointment booking, pet registration, order history and the notification inbox.
if (empty($isCustomer)) {
    http_response_code(404);
    exit;
}
?>
<div class="customer-portal" id="customer-portal" data-csrf="<?= $authToken ?>" data-paused-modules="<?= $pausedModules ?>">
    <header class="portal-header">
        <?= logo() ?>
        <nav aria-label="Customer navigation">
            <button type="button" data-portal-page="shop" aria-current="page">Shop</button>
            <button type="button" data-portal-page="booking">Book a Visit</button>
            <button type="button" data-portal-page="pets">Pet Management</button>
            <button type="button" data-portal-page="history">My Activity</button>
        </nav>
        <div class="portal-header-actions">
            <!-- The inbox uses a native disclosure so the bell is usable with a keyboard. -->
            <details id="portal-notifications" class="portal-notifications">
                <summary class="filter" aria-label="Appointment notifications">
                    <span aria-hidden="true">&#128276;</span>
                    <span class="portal-notification-count" id="portal-notification-count" hidden></span>
                </summary>
                <section class="portal-card portal-notification-panel" aria-labelledby="portal-booking-notices-title">
                    <header>
                        <h2 id="portal-booking-notices-title">Notifications</h2>
                        <button type="button" class="link" id="portal-notification-read" disabled>Mark all as read</button>
                    </header>
                    <ul id="portal-booking-notice-list"></ul>
                    <p id="portal-notification-status" class="portal-help" role="status"></p>
                </section>
            </details>
            <form method="post">
                <input type="hidden" name="action" value="logout">
                <input type="hidden" name="csrf" value="<?= $authToken ?>">
                <button class="filter" type="submit">Logout</button>
            </form>
        </div>
    </header>
    <main class="portal-content">
        <p class="portal-status" id="portal-status" role="status"></p>
        <p class="maintenance-notice" id="portal-booking-maintenance" role="status" hidden>Appointments are under maintenance. Please try again later.</p>
        <!-- The catalog and pickup cart are rendered from customer_read data. -->
        <section id="portal-shop" aria-labelledby="portal-shop-title">
            <div class="portal-heading">
                <div><h1 id="portal-shop-title">Shop Pet Supplies</h1><p>Reserve products online and pay when you pick them up.</p></div>
                <button type="button" class="filter" id="portal-refresh">Refresh availability</button>
            </div>
            <div class="portal-shop-grid">
                <div>
            <div class="portal-shop-filters">

                <label class="retail-search portal-search">
                    <span aria-hidden="true">&#8981;</span>
                    <input
                        type="search"
                        id="portal-search"
                        placeholder="Search products"
                        aria-label="Search products"
                    >
                </label>

                <select
                    id="portal-category-filter"
                    class="portal-category-filter"
                    aria-label="Filter by category"
                >
                    <option value="">All Categories</option>
                </select>

            </div>
                    <div id="portal-products" class="catalog-products"></div>
                </div>
                <aside class="portal-card portal-cart">
                    <h2>Your Cart <span id="portal-cart-count"></span></h2>
                    <div id="portal-cart-lines"></div>
                    <p class="portal-total"><span>Total</span><strong id="portal-cart-total"></strong></p>
                    <p class="maintenance-notice" id="portal-pickup-maintenance" hidden>Pickup reservations are under maintenance.</p>
                    <button type="button" class="primary" id="portal-order" disabled>Reserve for Pickup</button>
                </aside>
            </div>
        </section>
        <!-- Customers choose an available time and a pet from their own saved profiles. -->
<!-- Booking -->
<section id="portal-booking"
         aria-labelledby="portal-booking-title"
         hidden>

    <div class="portal-heading">
        <div>
            <h1 id="portal-booking-title">
                Book a Visit
            </h1>

            <p>Choose a service for your pet.</p>
        </div>
    </div>

<div class="portal-service-options">
    <button
        type="button"
        class="portal-service-card" aria-pressed="true"
        id="portal-grooming-card"
        data-booking-service="Grooming"
    >
        <span class="portal-service-icon grooming" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="22" cy="18" r="7" fill="currentColor" opacity=".18"/>
                <circle cx="42" cy="18" r="7" fill="currentColor" opacity=".18"/>
                <path d="M17 43L29 31" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
                <path d="M35 37L47 49" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
                <path d="M29 31L36 38" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
                <circle cx="17" cy="45" r="6" stroke="currentColor" stroke-width="4"/>
                <circle cx="47" cy="49" r="6" stroke="currentColor" stroke-width="4"/>
            </svg>
        </span>
        <strong>Pet Grooming</strong>
        <small>Schedule a grooming appointment</small>
    </button>

    <button
        type="button"
        class="portal-service-card" aria-pressed="false"
        id="portal-hotel-card"
        data-booking-service="Pet Hotel Check-in"
    >
        <span class="portal-service-icon hotel" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 30L32 14L52 30" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M18 28V50H46V28" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>
                <path d="M24 50V38H40V50" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="45" cy="20" r="4" fill="currentColor" opacity=".18"/>
                <circle cx="52" cy="25" r="3" fill="currentColor" opacity=".18"/>
            </svg>
        </span>
        <strong>Pet Hotel</strong>
        <small>Reserve overnight accommodation</small>
    </button>
</div>

    <div class="portal-booking-grid">

        <!-- Calendar -->
        <article class="portal-card portal-calendar">

            <div class="portal-calendar-header">

                <button class="filter"
                        type="button"
                        id="month-back"
                        aria-label="Previous month">
                    ‹
                </button>

                <h2 id="calendar-month"></h2>

                <button class="filter"
                        type="button"
                        id="month-next"
                        aria-label="Next month">
                    ›
                </button>

            </div>

            <div class="portal-calendar-days"
                 id="calendar-days">
            </div>

            <p class="portal-help"
               id="booking-calendar-help">

                Choose an available appointment date.
                All times are Manila time.

            </p>

        </article>

        <!-- Booking form -->
        <article class="portal-card">

            <h2 id="booking-form-title">
                Grooming Appointment
            </h2>

            <form class="portal-booking-form"
                  id="portal-booking-form">

                <input type="hidden"
                       name="service"
                       value="Grooming">

                <label class="retail-select-picker
                              retail-select-pet">

                    <span>Pet name</span>

                    <select name="pet"
                            aria-label="Pet name"
                            required>

                        <option value="">
                            Choose your pet
                        </option>

                    </select>

                </label>

                <p class="portal-help"
                   id="booking-pet-help"
                   hidden>

                    Register a pet in Pet Management
                    before booking.

                </p>

                <div id="booking-pet-details"
                     aria-live="polite"
                     hidden>
                </div>

                <p class="portal-grace-note">Please arrive on time. If no check-in is recorded within 15 minutes after your scheduled time, your booking will be cancelled as a no-show.</p>
                <p id="booking-selected-date">
                    Choose a date to see available times.
                </p>

                <div id="booking-slots"
                     class="booking-slots"
                     aria-label="Appointment times">
                </div>

                <!-- Pet Hotel duration -->
                <div id="portal-hotel-fields" hidden>

                    <label>
                        Check-out Date

                        <input type="date"
                               name="checkout_date"
                               id="portal-hotel-checkout">
                    </label>

                    <div class="portal-stay-summary">

                        <span>Total Stay</span>

                        <strong id="portal-stay-nights">
                            0 nights
                        </strong>

                    </div>

                    <p class="portal-help"
                       id="portal-hotel-setup-notice">

                        Pet Hotel availability is not
                        configured yet.

                    </p>

                </div>

                <button type="submit"
                        class="primary"
                        id="portal-book"
                        disabled>

                    Book Grooming

                </button>

            </form>

        </article>

    </div>

</section>
        <!-- Registration collects mandatory pet details and supplies them to the owner’s profile and booking choices. -->
        <section id="portal-pet-management" aria-labelledby="portal-pet-title" hidden>
            <div class="portal-heading"><h1 id="portal-pet-title">Pet Management</h1></div>
            <div class="portal-booking-grid">
                <article class="portal-card">
                    <h2>Register a Pet</h2>
                    <form class="portal-booking-form" id="portal-pet-form">
    <label>Pet name<input name="name" maxlength="100" required></label>
    <label class="retail-select-picker retail-select-species"><span>Species</span><select name="species" aria-label="Species" required>
        <option value="">Choose a species</option>
        <?php foreach (CUSTOMER_PET_SPECIES as $species): ?><option><?= htmlspecialchars($species, ENT_QUOTES, 'UTF-8') ?></option><?php endforeach; ?>
    </select></label>
    <label>Breed<input name="breed" maxlength="100" required></label>
    <label>Marking<input name="marking" maxlength="100" placeholder="e.g. White patch or None" required></label>
    <label>Picture of pet<input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required></label>
    <fieldset class="pet-contact-options">
        <legend>Receive confirmations via</legend>
        <div class="pet-contact-choices">
            <label><input type="radio" name="notification_method" value="email" checked>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/></svg> Email</label>
            <label><input type="radio" name="notification_method" value="sms">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 4h16v13H9l-5 4z" stroke-linejoin="round"/><path d="M8 9h8M8 13h5"/></svg> SMS</label>
        </div>
        <label id="pet-email-field">Owner's Gmail address<input type="email" name="owner_email" id="portal-owner-email" placeholder="example@gmail.com" maxlength="150" autocomplete="email" required></label>
        <label id="pet-sms-field" hidden>Owner's mobile number<input type="tel" name="owner_phone" placeholder="09XX XXX XXXX or +639XXXXXXXXX" maxlength="30" autocomplete="tel" disabled></label>
        <div id="pet-email-otp" class="pet-email-otp">
            <button type="button" class="filter" id="pet-send-email-otp">Send verification code</button>
            <label><span id="pet-code-label">Email verification code</span><input name="email_otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="6-digit code" required></label>
        </div>
        <p class="portal-help pet-contact-help" id="pet-contact-help">Verify your Gmail before registering your pet.</p>
    </fieldset>
    <button type="submit" class="primary" id="portal-register-pet">Register Pet</button>
</form>
                </article>
                <article class="portal-card"><h2>My Pets</h2><div id="portal-registered-pets"></div></article>
            </div>
        </section>
        <!-- Activity shows order receipts and appointment decisions returned for this account. -->
        <section id="portal-history" aria-labelledby="portal-history-title" hidden>
            <div class="portal-heading"><div><h1 id="portal-history-title">My Activity</h1><p>Check your pickup orders and booked visits.</p></div><button type="button" class="filter" id="refresh-activity">Refresh</button></div>
            <section class="portal-card portal-activity-calendar" id="portal-activity-calendar" aria-label="My Appointment Calendar"></section>
            <div class="portal-booking-grid">
                <article class="portal-card"><h2>Pickup Orders</h2><div id="portal-orders"></div></article>
                <article class="portal-card"><h2>Appointments</h2><div id="portal-appointments"></div></article>
            </div>
        </section>
    </main>

  <!-- Customer Receipt -->
<dialog class="portal-receipt" id="portal-receipt" aria-labelledby="portal-receipt-title">

    <div class="portal-receipt-card modern-receipt">

        <button type="button" class="close" aria-label="Close">×</button>

        <div class="portal-receipt-header">
            <div class="receipt-logo-wrap">
                <?= logo() ?>
            </div>

            <h2 id="portal-receipt-title">Pickup Order Receipt</h2>

            <p class="receipt-shop-name">Rem’s Pet Supplies &amp; Accessories Shop</p>

            <p class="receipt-meta" id="portal-receipt-datetime"></p>
        </div>

        <div class="receipt-divider"></div>

        <div class="portal-receipt-body" id="portal-receipt-content"></div>

        <div class="portal-receipt-footer">
            <p>Thank you for your reservation! Come back soon for more goodies for your furbabies.</p>
        </div>

        <form method="dialog" class="portal-receipt-actions">
            <button class="filter" autofocus>Close</button>
            <button type="button" class="primary" id="portal-receipt-download">Download PDF</button>
            <button type="button" class="primary" id="portal-receipt-print">Print Receipt</button>
        </form>

    </div>

</dialog>

<!-- Printable Receipt -->
<section class="portal-receipt-printout" aria-labelledby="portal-print-title">

    <div class="portal-receipt-paper modern-receipt">

        <div class="portal-receipt-header">
            <div class="receipt-logo-wrap">
                <?= logo() ?>
            </div>

            <h1 id="portal-print-title">Pickup Order Receipt</h1>

            <p class="receipt-shop-name">Rem’s Pet Supplies &amp; Accessories Shop</p>

            <p class="receipt-meta" id="portal-print-datetime"></p>
        </div>

        <div class="receipt-divider"></div>

        <div class="portal-receipt-body" id="portal-print-content"></div>

        <div class="portal-receipt-footer">
            <p>Thank you for your reservation! Come back soon for more goodies for your furbabies.</p>
        </div>

    </div>

</section>