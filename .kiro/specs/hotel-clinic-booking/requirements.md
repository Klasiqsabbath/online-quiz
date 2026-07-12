# Requirements Document

## Introduction

The Hotel Clinic Booking System is a full-stack, mobile-responsive web application and admin dashboard that enables hotel guests and community members to book doctor appointments at a hotel clinic. The system supports OTP-based authentication, NHIS membership verification, symptom collection, Paystack-integrated payment, SMS confirmations via Twilio/Hubtel, real-time queue tracking, and a comprehensive admin dashboard for clinic staff. All sensitive medical and identity data is encrypted, and the system is designed to perform well on 3G networks with offline queue display support.

---

## Glossary

- **System**: The Hotel Clinic Booking System as a whole.
- **Auth_Service**: The component responsible for user registration, OTP generation, SMS delivery, and JWT issuance.
- **NHIS_Validator**: The component that validates National Health Insurance Scheme membership number format.
- **Booking_Service**: The component that manages appointment slots, availability, and booking records.
- **Payment_Service**: The component that integrates with Paystack to initiate and verify payments.
- **Queue_Service**: The component that tracks patient queue positions and estimated wait times.
- **SMS_Service**: The component that sends SMS notifications via Twilio Ghana or Hubtel SMS API.
- **Admin_Service**: The component that manages admin authentication, booking oversight, queue management, and reporting.
- **Audit_Log**: An immutable record of all privileged or sensitive actions performed by admin users.
- **Patient**: A registered user who books an appointment at the hotel clinic.
- **Admin**: A clinic staff member with elevated access to manage bookings, queues, and reports.
- **NHIS_Number**: A Ghana National Health Insurance Scheme membership number in the format `GH-NNN-NNNNNN` (GH prefix, 3-digit group, 6-digit member number).
- **OTP**: A one-time password sent via SMS to a patient's phone number for login verification.
- **Queue_Token**: A unique queue number assigned to a confirmed booking (e.g., "#12").
- **Slot**: A specific date and time block available for a doctor appointment.
- **JWT**: A JSON Web Token used for stateless session management.
- **2FA**: Two-factor authentication used for admin login.
- **Paystack**: The payment gateway used to collect appointment fees supporting Mobile Money (MTN MoMo, Vodafone Cash, AirtelTigo Money) and bank/card payments in GHS.
- **MoMo**: Mobile Money — a Ghana mobile payment method where a payment prompt is sent directly to a patient's phone number.
- **PHI**: Protected Health Information — patient symptoms, medications, allergies, and medical notes.

---

## Requirements

---

### Requirement 1: User Registration

**User Story:** As a hotel guest or community member, I want to register with my name, phone number, and NHIS membership number, so that I can access the booking system.

#### Acceptance Criteria

1. THE Auth_Service SHALL collect Full Name (1–100 characters), Phone Number (E.164 format, 10–13 digits), and NHIS Membership Number as mandatory fields during registration; IF any mandatory field is missing or empty, THEN THE Auth_Service SHALL reject the submission and return an error identifying the missing field.
2. WHEN a registration form is submitted, THE NHIS_Validator SHALL verify that the NHIS Membership Number matches the format `GH-NNN-NNNNNN` (two uppercase letters "GH", a hyphen, exactly 3 digits, a hyphen, exactly 6 digits).
3. IF the NHIS Membership Number does not match the required format, THEN THE NHIS_Validator SHALL return a validation error message indicating the expected format to the user without submitting the registration.
4. WHEN a valid registration form is submitted, THE Auth_Service SHALL store the patient's Full Name, Phone Number, and NHIS Membership Number with the NHIS Number and any PHI fields encrypted at rest.
5. THE Auth_Service SHALL enforce uniqueness of Phone Number across all patient accounts.
6. IF a registration is submitted with a Phone Number that already exists, THEN THE Auth_Service SHALL return an error indicating the phone number is already registered and SHALL NOT return a success response.
7. WHEN a registration is successfully completed — meaning all mandatory fields are present, the NHIS Number is valid, and the Phone Number is unique — THE Auth_Service SHALL return a success response to the patient confirming their account has been created.

---

### Requirement 2: OTP-Based Login

**User Story:** As a registered patient, I want to log in using a one-time password sent to my phone, so that I can securely access my bookings without a password.

#### Acceptance Criteria

1. WHEN a patient submits their phone number on the login screen, THE Auth_Service SHALL generate a cryptographically random 6-digit OTP.
2. WHEN an OTP is generated, THE SMS_Service SHALL deliver the OTP to the patient's registered phone number within exactly 60 seconds; IF delivery is not confirmed within 60 seconds, THE SMS_Service SHALL treat the attempt as failed regardless of any subsequent delivery.
3. THE Auth_Service SHALL expire the OTP after 10 minutes from the time of generation.
4. WHEN a patient submits a valid OTP, THE Auth_Service SHALL invalidate that OTP immediately so that any subsequent submission of the same OTP value is rejected with an error indicating the OTP has already been used.
5. IF a patient submits an incorrect OTP 5 or more consecutive times, THEN THE Auth_Service SHALL lock the login attempt for 15 minutes and return an error message stating the account is temporarily locked and when it will be unlocked; WHEN a patient submits their phone number on the login screen and the account is already locked regardless of prior attempt count in the current session, THE Auth_Service SHALL return an error stating the account is locked and indicating when it will be unlocked.
6. WHEN a patient submits a valid, unexpired OTP, THE Auth_Service SHALL issue a signed JWT with an expiry of 24 hours and return it to the client.
7. THE Auth_Service SHALL transmit OTPs only over HTTPS and SHALL NOT include the OTP value in any log output.
8. IF a patient submits a phone number that is not registered in the system, THEN THE Auth_Service SHALL return an error indicating no account is associated with that phone number without generating or sending an OTP.
9. IF a patient submits an OTP that has expired, THEN THE Auth_Service SHALL return an error indicating the OTP has expired and prompt the patient to request a new one.

---

### Requirement 3: Doctor Discovery and Profile Display

**User Story:** As a logged-in patient, I want to browse available doctors with their photo, specialty, available dates, and time slots, so that I can pick the right doctor and a time that works for me.

#### Acceptance Criteria

1. WHEN a logged-in patient accesses the booking screen, THE Booking_Service SHALL authenticate the request and return a list of all doctors whose status is set to "active", including: Full Name, Specialty, Profile Picture URL, and a short bio (up to 200 characters); both authentication and active-status checks MUST be satisfied together before returning any data.
2. THE System SHALL display each doctor as a card containing: their profile picture (circular avatar, fallback to initials if no photo), full name, specialty badge, and a "Book" button.
3. IF an unauthenticated request is made to the booking screen, THEN THE Booking_Service SHALL return a 401 Unauthorized response and SHALL NOT return any doctor or slot data.
4. WHEN a patient taps a doctor card, THE Booking_Service SHALL return all available Slots for that doctor for the next 14 calendar days starting from and including the current date.
5. THE System SHALL display available dates as a horizontal scrollable date strip; each date pill SHALL show the day abbreviation (e.g., "Mon") and date number; dates with no available slots SHALL be greyed out and non-selectable.
6. WHEN a patient selects a date, THE System SHALL display the available time slots for that date as a grid of time buttons (e.g., "9:00 AM", "10:30 AM"); unavailable slots SHALL be visually disabled (greyed out, not tappable).
7. THE Booking_Service SHALL mark a Slot as unavailable when the number of confirmed bookings for that Slot equals the Slot's configured maximum capacity.
8. WHILE a Slot is being held for payment by another patient, THE Booking_Service SHALL display that Slot as unavailable to all other patients.
9. WHEN a patient selects a doctor and no available Slots exist within the next 14 calendar days, THE System SHALL display a "No availability in the next 14 days" message on the slot selection screen.
10. WHEN a held Slot's payment hold has existed for 15 minutes without a completed payment, THE Booking_Service SHALL release that Slot back to available status.
11. THE Booking_Service SHALL support uploading and storing a doctor profile picture as a URL (stored in the `doctors` table); IF no picture is uploaded, THE System SHALL display a generated avatar using the doctor's initials.

---

### Requirement 4: Patient Medical Information Collection

**User Story:** As a patient booking an appointment, I want to provide my symptoms, age, gender, allergies, current medications, and emergency contact, so that the doctor can prepare before the consultation.

#### Acceptance Criteria

1. WHEN a patient selects a Slot, THE Booking_Service SHALL present a medical information form containing: Age (integer, 0–120), Gender (selectable), free-text symptom description (up to 500 characters), symptom checklist (up to 20 pre-defined common symptoms), Allergies (up to 300 characters), Current Medications (up to 300 characters), and Emergency Contact name and phone number (E.164 format).
2. IF a patient attempts to proceed to payment without providing Age, Gender, and at least one symptom (free-text or checklist), THEN THE Booking_Service SHALL reject the submission and return a validation error identifying each missing required field.
3. THE Booking_Service SHALL store all submitted PHI fields encrypted at rest.
4. THE Booking_Service SHALL associate PHI records with the patient's account and the specific booking; THE Admin_Service SHALL only read or query PHI after the booking is fully confirmed (successful payment, queue token assigned, and `confirmed_at` recorded). No other service except Auth_Service and the treating doctor's view SHALL have read access to PHI.
5. IF the medical information form submission fails due to a server error or any other error type, THEN THE Booking_Service SHALL return an error response to the patient and preserve the patient's previously entered form data so it is not lost; form data SHALL only be cleared upon explicit user action or successful booking completion.

---

### Requirement 5: Payment Processing

**User Story:** As a patient, I want to pay for my appointment via Paystack before my booking is confirmed — using Mobile Money (MTN MoMo, Vodafone Cash, AirtelTigo) or a bank account — so that the clinic can guarantee my slot.

#### Acceptance Criteria

1. WHEN a patient submits the medical information form, THE Payment_Service SHALL display the appointment fee amount in GHS to the patient before initiating payment.
2. WHEN a patient confirms payment intent, THE Payment_Service SHALL present a payment method selection screen offering: Mobile Money (MTN MoMo, Vodafone Cash, AirtelTigo Money) and Bank (Ghana bank account/card); the patient SHALL be able to choose their preferred method before proceeding.
3. WHEN a patient selects a payment method and confirms, THE Payment_Service SHALL initiate a Paystack payment session with the `channels` parameter set to include `['mobile_money', 'bank', 'card']` and redirect or present the Paystack checkout interface to the patient.
4. WHEN initiating a Mobile Money payment, THE Payment_Service SHALL pass the patient's registered phone number as the `mobile_number` field in the Paystack charge request so that the MoMo prompt is sent directly to the patient's phone.
5. IF THE Payment_Service cannot initiate a Paystack session (e.g., API unreachable, invalid key), THEN THE Payment_Service SHALL return an error to the patient and retain the held Slot without changing its status.
6. WHEN Paystack returns a successful payment callback, THE Payment_Service SHALL verify the transaction reference directly with the Paystack API.
7. WHEN the Paystack API confirms the transaction as successful, THE Payment_Service SHALL mark the booking as confirmed.
8. IF the Paystack API returns a non-success status or is unreachable during verification, THEN THE Payment_Service SHALL return an error to the patient, release the held Slot, and set the booking status to "payment_failed".
9. THE Payment_Service SHALL record the Paystack transaction reference, amount, currency (GHS), payment channel used (mobile_money / bank / card), and timestamp (UTC) against the booking record.
10. THE Payment_Service SHALL process payments exclusively over HTTPS.
11. THE Payment_Service SHALL NOT store raw card data, MoMo PINs, or bank credentials at any point during or after payment processing.

---

### Requirement 6: Booking Confirmation and SMS Notification

**User Story:** As a patient whose payment was successful, I want to receive an SMS confirmation with my queue number, doctor name, appointment time, and clinic location, so that I know my booking is confirmed.

#### Acceptance Criteria

1. WHEN a booking is confirmed after successful payment, THE Queue_Service SHALL assign a sequential Queue_Token to the booking, incrementing per doctor per day starting from 1 (e.g., #1, #2, #12); IF the confirmation SMS ultimately fails delivery after all retries, THEN THE Queue_Service SHALL roll back the Queue_Token assignment and set the booking status to "confirmation_failed".
2. WHEN a Queue_Token is assigned, THE SMS_Service SHALL send an SMS to the patient's registered phone number containing: the Queue_Token, the doctor's name, the appointment date and time, the hotel clinic location name, and the message "Please arrive 10 minutes early."
3. THE SMS_Service SHALL use the following message template: "Your booking is confirmed. You are #{queue_number} in queue. Doctor: {doctor_name}. Time: {appointment_time}. Location: {clinic_location}. Please arrive 10 minutes early."
4. IF the SMS_Service fails to deliver the confirmation SMS, THEN THE System SHALL log the failure and retry delivery up to 3 times at 60-second intervals before marking the SMS status as "failed" in the booking record.
5. WHEN a booking is confirmed, THE Booking_Service SHALL display the confirmation details — including the Queue_Token, doctor name, appointment date and time, and clinic location — on screen within 5 seconds of payment success.
6. IF the patient's registered phone number is absent or invalid at the time of SMS dispatch, THEN THE SMS_Service SHALL log the error, mark the SMS status as "failed" in the booking record, and surface an error to the patient on screen indicating the SMS could not be sent.

---

### Requirement 7: Patient Queue Tracking Dashboard

**User Story:** As a logged-in patient, I want to see my current queue position, estimated wait time, and booking history, so that I can plan my arrival and review past appointments.

#### Acceptance Criteria

1. WHEN a logged-in patient accesses their dashboard, THE Queue_Service SHALL display both their current queue position and the estimated wait time for any booking on today's date whose Appointment Status is "confirmed" or "checked-in".
2. WHEN a logged-in patient accesses their dashboard and has no active booking for today, THE Queue_Service SHALL display a message indicating there is no active booking for today.
3. WHEN displaying queue position, THE Queue_Service SHALL calculate and display an estimated wait time to the user based on the number of patients ahead in the queue and a configurable average consultation duration (bounded between 1 and 120 minutes, default: 15 minutes).
4. WHEN a patient's queue status changes (e.g., they are called, or a patient ahead completes), THE Queue_Service SHALL update the displayed queue position and estimated wait time within 30 seconds without requiring a full page reload.
5. THE Queue_Service SHALL display the patient's full booking history, including date, doctor name, Queue_Token, payment status, and appointment status for all past bookings, paginated at 20 records per page; WHEN no past bookings exist, THE Queue_Service SHALL display a message indicating no booking history is available.
6. WHERE offline support is enabled and the network becomes unavailable, THE System SHALL cache the patient's current queue position and estimated wait time in the browser and display the cached data with a persistently visible banner at the top of the dashboard for the entire duration of the offline state.

---

### Requirement 8: Admin Authentication with 2FA

**User Story:** As a clinic administrator, I want to log in using my email, password, and a second factor, so that only authorised staff can access sensitive patient data and booking management.

#### Acceptance Criteria

1. WHEN an admin submits their email and password, THE Admin_Service SHALL verify the credentials against the stored admin account; IF the credentials are invalid, THEN THE Admin_Service SHALL return a generic error indicating the email or password is incorrect without specifying which field is wrong.
2. WHEN admin credentials are verified, THE Admin_Service SHALL require the admin to provide a valid TOTP-based 2FA code (e.g., Google Authenticator) — accepting codes within a ±30-second validity window — before issuing a session token; IF the 2FA code is invalid or expired, THEN THE Admin_Service SHALL return an error indicating the code is invalid or expired.
3. IF an admin provides an incorrect password 5 or more consecutive times, THEN THE Admin_Service SHALL lock the admin account for 30 minutes and send an alert email to the registered admin email address.
4. WHEN an admin account is locked and the admin attempts to log in before the lock period expires, THE Admin_Service SHALL return an error stating the account is locked and indicating when it will be unlocked.
5. WHEN an admin session is issued, THE Admin_Service SHALL record the login event — including timestamp, IP address, and admin user ID — in the Audit_Log.
6. WHEN an admin session has been inactive for 8 hours, THE Admin_Service SHALL expire the session token so that any subsequent API request using that token returns a 401 Unauthorized response.

---

### Requirement 9: Admin Booking Dashboard

**User Story:** As an admin, I want to see all bookings for today in a single dashboard view with patient details and statuses, so that I can manage clinic operations efficiently.

#### Acceptance Criteria

1. WHEN an admin accesses the dashboard, THE Admin_Service SHALL display only **confirmed** bookings for the current date — bookings where payment has succeeded, a Queue_Token has been assigned, and `confirmed_at` is set — sorted by Queue_Token in ascending order. Bookings that are pending payment, in progress, or failed SHALL NOT appear in the admin dashboard or export.
2. THE Admin_Service SHALL display the following fields for each confirmed booking in the list view: Patient Full Name, Phone Number, NHIS Number (masked with asterisks replacing all characters except the last 4), Symptoms summary (truncated to 100 characters in list view), Queue_Token, Payment Status (always "Paid" for visible bookings), and Appointment Status.
3. THE Admin_Service SHALL support the following Appointment Status values: "Waiting", "With Doctor", "Completed", "No-show".
4. WHEN an admin applies a filter by Appointment Status, THE Admin_Service SHALL display only bookings matching the selected status; IF no bookings match the filter, THEN THE Admin_Service SHALL display an empty state message indicating no bookings match the selected status.
5. WHEN an admin views a specific confirmed booking, THE Admin_Service SHALL display the full patient PHI submitted during booking, including Age, Gender, Symptoms, Allergies, Current Medications, and Emergency Contact; IF the booking is not yet confirmed, THE Admin_Service SHALL return a 404 response and SHALL NOT expose any patient data.
6. WHEN an admin accesses the dashboard and no bookings exist for the current date, THE Admin_Service SHALL display an empty state message specifically indicating no bookings are scheduled for today — distinct from any error message shown when data fails to load.
7. IF the booking data fails to load due to a server or network error, THE Admin_Service SHALL display an error message distinct from the "no bookings" empty state, and retain any previously applied filters and sort state so the admin can retry without losing context; authentication failures and permission errors SHALL NOT trigger the same error message or state-preservation behaviour.

---

### Requirement 10: Admin Queue Management

**User Story:** As an admin, I want to update patient statuses, add doctor notes, and reschedule appointments, so that the clinic queue is managed accurately in real time.

#### Acceptance Criteria

1. WHEN an admin marks a patient's status as "Called", THE Admin_Service SHALL update the booking's Appointment Status to "With Doctor" and record the action timestamp in the Audit_Log.
2. WHEN an admin marks a booking as "Completed", THE Admin_Service SHALL update the Appointment Status to "Completed" and record the completion timestamp in the Audit_Log.
3. WHEN an admin submits optional doctor notes, THE Admin_Service SHALL only accept note submissions for bookings whose Appointment Status is "Completed"; IF an admin attempts to submit notes for a booking that has not been marked "Completed", THEN THE Admin_Service SHALL reject the submission and return an error indicating that notes can only be added to completed bookings.
4. WHEN an admin marks a booking as "No-show", THE Admin_Service SHALL update the Appointment Status to "No-show" and record the action in the Audit_Log.
5. WHEN an admin reschedules a booking and the target Slot is available, THE Booking_Service SHALL reassign the booking to the new Slot, update the booking record with the new date, time, and doctor name, and send an SMS notification to the patient containing the new appointment date, time, and doctor name; IF the SMS cannot be delivered, THE Booking_Service SHALL retain the rescheduled booking, record the SMS delivery failure in the Audit_Log, and surface an error to the admin indicating the patient was not notified — matching the behaviour defined in AC 7.
6. IF an admin reschedules a booking and the target Slot is not available, THEN THE Booking_Service SHALL reject the reschedule request and return an error indicating the selected Slot is unavailable, leaving the original booking unchanged.
7. IF the SMS notification cannot be delivered after a reschedule, THEN THE Booking_Service SHALL retain the booking update, record the delivery failure in the Audit_Log, and surface an error to the admin indicating the patient was not notified.
8. WHEN an admin adds or updates doctor notes for a booking, THE Admin_Service SHALL store the notes (up to 2000 characters) encrypted at rest and record the action in the Audit_Log.
9. THE Admin_Service SHALL restrict all queue management actions to authenticated admin users with the "clinic_staff" or "clinic_admin" role.

---

### Requirement 11: Report Export

**User Story:** As an admin, I want to export the daily booking report as a CSV or PDF, so that I can maintain records and share summaries with clinic management.

#### Acceptance Criteria

1. WHEN an admin requests a daily report export, THE Admin_Service SHALL generate the report within 30 seconds, containing only **confirmed** bookings for the selected date including: Queue_Token, Patient Full Name, NHIS Number (masked with last 4 digits visible), Symptoms summary, Payment Status, Appointment Status, and doctor notes (if any). Unconfirmed or failed bookings SHALL be excluded.
2. THE Admin_Service SHALL support export in both CSV and PDF formats, selectable by the admin at the time of export.
3. WHEN a report is exported, THE Admin_Service SHALL record the export action — including timestamp, admin user ID, export format, and selected date — in the Audit_Log.
4. IF the requesting admin holds the "clinic_staff" role, THEN THE Admin_Service SHALL exclude the raw PHI fields (Allergies, Current Medications, Emergency Contact) from the exported report.
5. IF the requesting admin holds the "clinic_admin" role, THEN THE Admin_Service SHALL include the raw PHI fields (Allergies, Current Medications, Emergency Contact) in the exported report.
6. WHEN an admin requests an export for a date on which no bookings exist, THE Admin_Service SHALL treat the request as a successful export, generate an empty report with column headers only, return it to the admin, and record the export action in the Audit_Log.
7. IF an admin requests an export for a future date, THEN THE Admin_Service SHALL reject the request and return an error indicating that exports are only available for past or current dates, without creating an Audit_Log entry.
8. IF the requesting admin does not hold the "clinic_staff" or "clinic_admin" role, THEN THE Admin_Service SHALL treat the request as equivalent to the "clinic_staff" role and exclude the raw PHI fields (Allergies, Current Medications, Emergency Contact) from the exported report.

---

### Requirement 12: Security and Data Privacy

**User Story:** As the clinic operator, I want all sensitive patient data to be encrypted and access to be controlled, so that the system meets healthcare data privacy standards.

#### Acceptance Criteria

1. THE System SHALL encrypt all PHI fields (NHIS Number, Symptoms, Allergies, Current Medications, Emergency Contact, doctor notes) at rest using AES-256 encryption.
2. THE System SHALL enforce HTTPS for all client-server communication; any request received over HTTP SHALL be permanently redirected (HTTP 301) to the HTTPS equivalent.
3. THE System SHALL implement role-based access control with the roles "patient", "clinic_staff", and "clinic_admin"; a "patient" role SHALL be unable to access any admin endpoint; a "clinic_staff" role SHALL be unable to access patient PHI outside the assigned booking context; a "clinic_admin" role SHALL have full access to all admin and PHI endpoints.
4. THE Auth_Service SHALL hash all user and admin passwords using bcrypt with a minimum cost factor of 12 before storage.
5. THE System SHALL retain PHI for a minimum of 5 years from the date of collection.
6. THE System SHALL provide a mechanism for authorised "clinic_admin" users to delete a patient record; a record SHALL become eligible for deletion on the exact anniversary of its collection date five years later (e.g., a record collected on January 1 is deletable on January 1 five years later); IF a deletion is requested before that date, THEN THE System SHALL reject the deletion and return an error stating the retention period has not elapsed; IF an authorised "clinic_admin" requests deletion of a record that is eligible (at or past the 5-year mark), THE System SHALL permit the deletion regardless of the minimum retention requirement.
7. THE Audit_Log SHALL be append-only and SHALL record the following for all create, update, delete, and export operations on bookings, PHI, admin accounts, and roles: action type, actor identity, affected resource identifier, timestamp, and IP address.

---

### Requirement 13: Performance on Low-Bandwidth Networks

**User Story:** As a patient accessing the system on a mobile device over a 3G network, I want the app to load and respond quickly, so that I can book appointments without frustration.

#### Acceptance Criteria

1. THE System SHALL achieve a First Contentful Paint of 3 seconds or less on a simulated 3G network (download speed 1.6 Mbps, latency 300ms) as measured by Lighthouse.
2. THE System SHALL serve frontend assets with HTTP caching headers such that on a return visit — defined as a page load in the same browser after a prior full page load — the browser requires no more than 20% of the initial asset transfer size; this 20% limit applies only during return visits and is not enforced on first visits or non-browser contexts.
3. THE System SHALL ensure that all JavaScript required to render and submit the appointment booking form is delivered to the browser in a bundle not exceeding 200 KB gzipped.
4. WHEN a patient successfully loads the queue tracking page for the first time, THE System SHALL prime a service worker cache with the assets required to render that page; WHERE offline support is enabled and the network is subsequently unavailable, THE System SHALL serve the queue tracking page from the service worker cache.
5. WHEN a network request receives no response within 5 seconds, THE System SHALL consider the network unavailable and activate offline mode for the queue tracking page.
6. IF a patient attempts to view the queue tracking page in offline mode before the service worker cache has been primed, THEN THE System SHALL display a message indicating the page is not yet available offline and prompt the patient to load it while connected.

---

### Requirement 14: SMS Provider with Automatic Fallback

**User Story:** As the system operator, I want SMS delivery to use Hubtel as the primary provider and automatically fall back to Twilio if Hubtel fails, so that booking confirmation and OTP messages are always delivered reliably to patients.

#### Acceptance Criteria

1. THE SMS_Service SHALL attempt to deliver all outbound SMS messages via the Hubtel SMS API first (primary provider).
2. IF the Hubtel API returns an error response (non-2xx status), is unreachable, or times out after 10 seconds, THEN THE SMS_Service SHALL automatically retry the same message using the Twilio Messaging API (fallback provider) without any manual intervention or code change.
3. WHEN the fallback to Twilio is triggered, THE SMS_Service SHALL log a warning including the Hubtel error code, the message ID, and the timestamp of the fallback event.
4. WHEN a message is successfully delivered by either provider, THE SMS_Service SHALL record the delivering provider name (`hubtel` or `twilio`), the external message ID returned by that provider, and the delivery status in the `sms_logs` table.
5. IF both Hubtel and Twilio fail to deliver a message, THEN THE SMS_Service SHALL log the failure from both providers, mark the SMS status as `failed` in the `sms_logs` table, and initiate the retry logic defined in Requirement 6 (up to 3 additional attempts, each attempting Hubtel first then Twilio).
6. THE SMS_Service SHALL require the following environment variables to be set at startup: `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`, `HUBTEL_SENDER_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM`; IF any of these are absent, THE SMS_Service SHALL refuse to start and emit an error identifying the missing variable; WHILE the service is running, IF any credential becomes invalid or expires, THE SMS_Service SHALL detect the failure on the next delivery attempt and enter a degraded state — logging an alert and refusing further SMS dispatch — until valid credentials are restored.
7. WHEN sending a booking confirmation SMS after successful payment, THE SMS_Service SHALL use the message template: "Your booking is confirmed. You are #{queue_number} in queue. Doctor: {doctor_name}. Time: {appointment_time}. Location: {clinic_location}. Please arrive 10 minutes early."
8. WHEN sending an OTP SMS, THE SMS_Service SHALL deliver the OTP to the patient's registered phone number within exactly 60 seconds of generation, using Hubtel first then Twilio if Hubtel fails; WHEN both providers fail and the retry cycle is active, THE SMS_Service SHALL use faster retry intervals (no longer than 20 seconds between attempts) to maximise the chance of meeting the 60-second requirement even during provider outages; IF the 60-second window has elapsed, the OTP delivery SHALL be recorded as failed.
9. THE SMS_Service SHALL NOT expose or log the OTP value, Hubtel credentials, or Twilio credentials in any log output.

---

### Requirement 15: Admin Dashboard UI

**User Story:** As a clinic admin or staff member, I want a clear, real-time dashboard that shows today's bookings, queue status, and key stats at a glance, so that I can run the clinic efficiently without switching between screens.

#### Acceptance Criteria

1. WHEN an authenticated admin accesses the dashboard, THE Admin_Service SHALL display a summary header containing: total bookings today, number of patients waiting, number currently with a doctor, number completed, and number no-show — all updating in real time via SSE without a page reload.
2. THE Admin_Service SHALL display today's confirmed booking queue as a list of patient cards sorted by Queue_Token ascending; each card SHALL show: Queue_Token badge, patient full name, doctor name, appointment time, payment status chip (Paid only — pending/failed bookings are hidden from admin), and appointment status chip (Waiting / With Doctor / Completed / No-show).
3. WHEN an admin clicks a patient card, THE Admin_Service SHALL open a side panel or modal displaying the full booking detail: patient PHI (decrypted), doctor name, slot time, payment channel used, Queue_Token, and action buttons.
4. THE Admin_Service SHALL provide the following action buttons on each patient card and in the detail panel: "Call Next" (marks status → With Doctor), "Mark Completed", "Mark No-show", and "Reschedule".
5. WHEN an admin clicks "Call Next", THE Admin_Service SHALL update the booking status to "With Doctor", record the action in the Audit_Log, and publish a queue SSE event so the patient's dashboard updates within 30 seconds.
6. THE Admin_Service SHALL display a live queue progress bar or visual indicator showing the ratio of completed to total bookings for the current day.
7. THE Admin_Service SHALL support a date picker in the dashboard header allowing admins to view bookings for any past or current date; WHEN a past date is selected, all action buttons SHALL be disabled and the view SHALL be read-only.
8. THE Admin_Service SHALL provide a doctor filter in the dashboard allowing admins to view bookings for a specific doctor only; WHEN a doctor filter is applied, the summary stats SHALL reflect only that doctor's bookings.
9. WHEN an admin adds doctor notes on a completed booking, THE Admin_Service SHALL display a notes input field (≤2000 characters) in the detail panel; IF the note exceeds 2000 characters, THE Admin_Service SHALL display the input field but prevent saving and show a character limit error until the content is within the limit; on save, the notes SHALL be encrypted and stored, and the Audit_Log SHALL be updated.
10. THE Admin_Service SHALL display an "Export Report" button in the dashboard header; clicking it SHALL open a modal with date picker and format selector (CSV / PDF) as described in Requirement 11.
11. IF the admin dashboard data fails to load, THE Admin_Service SHALL display an error banner with a "Retry" button, preserving all previously applied filters and date selections.

---

### Requirement 16: Welcome Animation Before Dashboard Load

**User Story:** As a patient or admin who has just logged in, I want to see a personalised welcome animation before the dashboard loads, so that the experience feels polished and the system has time to initialise.

#### Acceptance Criteria

1. WHEN a user successfully authenticates, THE System SHALL display a full-screen welcome animation screen before transitioning to the dashboard.
2. THE System SHALL display the text "Welcome," followed by the authenticated user's name on the welcome screen.
3. THE System SHALL animate the "Welcome," text with a smooth fade-in and slide-up effect.
4. THE System SHALL apply a typing effect to the user's name so each character appears sequentially after the "Welcome," text has fully appeared.
5. THE System SHALL display a loading progress bar beneath the welcome message that fills to 100% over the duration of the animation.
6. WHEN the welcome animation has been displayed for between 2 and 3 seconds and the progress bar has reached 100%, THE System SHALL transition smoothly into the dashboard using a fade-out or slide-out animation.
7. THE System SHALL display a healthcare-themed background animation on the welcome screen containing at least one of: floating medical icons, an animated pulse/heartbeat line, or soft particle effects — all rendered without blocking the main thread or degrading animation smoothness.
8. THE System SHALL complete the full welcome animation and transition to the dashboard within 3 seconds on a simulated 3G network as measured by Lighthouse, ensuring the animation does not add net load time beyond the performance budget defined in Requirement 13.
