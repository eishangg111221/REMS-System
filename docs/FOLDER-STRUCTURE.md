# REMS System Folder Structure

## modules
- admin: Administrator views and functions.
- customer: Customer portal, pets and bookings.
- staff: Staff authentication and functions.
- super-admin: System management and maintenance.
- shared/backend: Shared database and business logic.
- shared/views: Shared interface components.

## assets
- css: Shared and role-specific styles.
- js: Shared and role-specific JavaScript.
- vendor: Frontend libraries.
- Existing images: Retained for database compatibility.

## services/notifications
- Email and SMS delivery.
- OTP verification support.
- Booking confirmation and PDF generation.

## database
- SQL files and database documentation.
- Automatic booking deadline processing.
- Appointment notification workers.

## Root files
- index.php: Main system entry point.
- router.php: Request routing.
- start.ps1: System startup.
- composer.json: PHP dependencies.

## Security
Private credentials are stored outside the repository.
Never commit passwords, API credentials or database secrets.
