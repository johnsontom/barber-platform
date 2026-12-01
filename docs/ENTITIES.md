# Application entities

Every application table is represented below. Account roles additionally use Customer, SalonOwner, and Administrator subclasses of User. SQL column names and composite identities are preserved.

| SQL table | Model class | Primary key |
| --- | --- | --- |
| users | [User](../models/users/user.js) | id |
| password_reset_tokens | [PasswordResetToken](../models/users/password-reset-token.js) | user_id |
| email_verification_tokens | [EmailVerificationToken](../models/users/email-verification-token.js) | user_id |
| service_categories | [ServiceCategory](../models/salons/service-category.js) | slug |
| salons | [Salon](../models/salons/salon.js) | id |
| favourite_salons | [FavouriteSalon](../models/salons/favourite-salon.js) | customer_id, salon_id |
| salon_barbers | [Barber](../models/salons/barber.js) | id |
| services | [Service](../models/salons/service.js) | id |
| salon_barber_services | [BarberService](../models/salons/barber-service.js) | barber_id, service_id |
| barber_weekly_availability | [WeeklyAvailability](../models/availability/weekly-availability.js) | barber_id, weekday |
| barber_availability_dates | [DateAvailability](../models/availability/date-availability.js) | barber_id, availability_date |
| appointments | [Appointment](../models/bookings/appointment.js) | id |
| conversations | [Conversation](../models/messaging/conversation.js) | id |
| messages | [Message](../models/messaging/message.js) | id |
| salon_images | [SalonImage](../models/salons/salon-image.js) | id |
| reviews | [SalonReview](../models/reviews/salon-review.js) | id |
| barber_reviews | [BarberReview](../models/reviews/barber-review.js) | id |
| appointment_quotes | [BookingQuote](../models/bookings/booking-quote.js) | appointment_id |
| forum_posts | [ForumPost](../models/community/forum-post.js) | id |
| forum_comments | [ForumComment](../models/community/forum-comment.js) | id |
| forum_post_likes | [ForumPostLike](../models/community/forum-post-like.js) | post_id, user_id |
| forum_comment_likes | [ForumCommentLike](../models/community/forum-comment-like.js) | comment_id, user_id |
| barber_home_weekly_availability | [HomeWeeklyAvailability](../models/availability/home-weekly-availability.js) | barber_id, weekday |
| barber_home_availability_dates | [HomeDateAvailability](../models/availability/home-date-availability.js) | barber_id, availability_date |
| platform_fee_settings | [PlatformFeeSetting](../models/payments/platform-fee-setting.js) | booking_type |
| booking_payments | [BookingPayment](../models/payments/booking-payment.js) | id |
| booking_refunds | [BookingRefund](../models/payments/booking-refund.js) | id |
| booking_refund_attempts | [RefundAttempt](../models/payments/refund-attempt.js) | refund_id, attempt_number |
| payment_webhook_events | [PaymentWebhookEvent](../models/payments/payment-webhook-event.js) | provider_event_id |
| platform_jobs | [PlatformJob](../models/platform/platform-job.js) | id |
| admin_audit_logs | [AdminAuditLog](../models/platform/admin-audit-log.js) | id |
| platform_notifications | [PlatformNotification](../models/notifications/platform-notification.js) | id |
| chat_moderation_logs | [ModerationIncident](../models/messaging/moderation-incident.js) | id |
| user_restrictions | [UserRestriction](../models/users/user-restriction.js) | id |
| chat_message_requests | [ChatMessageRequest](../models/messaging/chat-message-request.js) | user_id, request_hash |
| appointment_events | [AppointmentEvent](../models/notifications/appointment-event.js) | id |
| appointment_notification_reads | [AppointmentNotificationRead](../models/notifications/appointment-notification-read.js) | user_id, appointment_id |

See [CODE_GUIDE.md](CODE_GUIDE.md) for mapping and usage conventions. `models/schema-map.json` also records each model's declared columns.
