"use strict";

/** Entity catalogue. Every application table has exactly one registered model. */
const User = require("./users/user");
const PasswordResetToken = require("./users/password-reset-token");
const EmailVerificationToken = require("./users/email-verification-token");
const ServiceCategory = require("./salons/service-category");
const Salon = require("./salons/salon");
const FavouriteSalon = require("./salons/favourite-salon");
const Barber = require("./salons/barber");
const Service = require("./salons/service");
const BarberService = require("./salons/barber-service");
const WeeklyAvailability = require("./availability/weekly-availability");
const DateAvailability = require("./availability/date-availability");
const Appointment = require("./bookings/appointment");
const Conversation = require("./messaging/conversation");
const Message = require("./messaging/message");
const SalonImage = require("./salons/salon-image");
const SalonReview = require("./reviews/salon-review");
const BarberReview = require("./reviews/barber-review");
const BookingQuote = require("./bookings/booking-quote");
const ForumPost = require("./community/forum-post");
const ForumComment = require("./community/forum-comment");
const ForumPostLike = require("./community/forum-post-like");
const ForumCommentLike = require("./community/forum-comment-like");
const HomeWeeklyAvailability = require("./availability/home-weekly-availability");
const HomeDateAvailability = require("./availability/home-date-availability");
const PlatformFeeSetting = require("./payments/platform-fee-setting");
const BookingPayment = require("./payments/booking-payment");
const BookingRefund = require("./payments/booking-refund");
const RefundAttempt = require("./payments/refund-attempt");
const PaymentWebhookEvent = require("./payments/payment-webhook-event");
const PlatformJob = require("./platform/platform-job");
const AdminAuditLog = require("./platform/admin-audit-log");
const PlatformNotification = require("./notifications/platform-notification");
const ModerationIncident = require("./messaging/moderation-incident");
const UserRestriction = require("./users/user-restriction");
const ChatMessageRequest = require("./messaging/chat-message-request");
const AppointmentEvent = require("./notifications/appointment-event");
const AppointmentNotificationRead = require("./notifications/appointment-notification-read");
const entityTypes = Object.freeze({
  users: User,
  password_reset_tokens: PasswordResetToken,
  email_verification_tokens: EmailVerificationToken,
  service_categories: ServiceCategory,
  salons: Salon,
  favourite_salons: FavouriteSalon,
  salon_barbers: Barber,
  services: Service,
  salon_barber_services: BarberService,
  barber_weekly_availability: WeeklyAvailability,
  barber_availability_dates: DateAvailability,
  appointments: Appointment,
  conversations: Conversation,
  messages: Message,
  salon_images: SalonImage,
  reviews: SalonReview,
  barber_reviews: BarberReview,
  appointment_quotes: BookingQuote,
  forum_posts: ForumPost,
  forum_comments: ForumComment,
  forum_post_likes: ForumPostLike,
  forum_comment_likes: ForumCommentLike,
  barber_home_weekly_availability: HomeWeeklyAvailability,
  barber_home_availability_dates: HomeDateAvailability,
  platform_fee_settings: PlatformFeeSetting,
  booking_payments: BookingPayment,
  booking_refunds: BookingRefund,
  booking_refund_attempts: RefundAttempt,
  payment_webhook_events: PaymentWebhookEvent,
  platform_jobs: PlatformJob,
  admin_audit_logs: AdminAuditLog,
  platform_notifications: PlatformNotification,
  chat_moderation_logs: ModerationIncident,
  user_restrictions: UserRestriction,
  chat_message_requests: ChatMessageRequest,
  appointment_events: AppointmentEvent,
  appointment_notification_reads: AppointmentNotificationRead
});
module.exports = {
  User,
  PasswordResetToken,
  EmailVerificationToken,
  ServiceCategory,
  Salon,
  FavouriteSalon,
  Barber,
  Service,
  BarberService,
  WeeklyAvailability,
  DateAvailability,
  Appointment,
  Conversation,
  Message,
  SalonImage,
  SalonReview,
  BarberReview,
  BookingQuote,
  ForumPost,
  ForumComment,
  ForumPostLike,
  ForumCommentLike,
  HomeWeeklyAvailability,
  HomeDateAvailability,
  PlatformFeeSetting,
  BookingPayment,
  BookingRefund,
  RefundAttempt,
  PaymentWebhookEvent,
  PlatformJob,
  AdminAuditLog,
  PlatformNotification,
  ModerationIncident,
  UserRestriction,
  ChatMessageRequest,
  AppointmentEvent,
  AppointmentNotificationRead,
  Customer: User.Customer,
  SalonOwner: User.SalonOwner,
  Administrator: User.Administrator,
  entityTypes
};
