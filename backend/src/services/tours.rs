use chrono::NaiveDate;
use uuid::Uuid;

use crate::security::tokens::{generate_booking_code, phone_last4};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SlotBookingCheckError {
    Closed,
    Full,
    InvalidAttendees,
    InvalidPhone,
}

/// Validates attendee counts, phone digits, slot open flag, and remaining capacity.
pub fn validate_booking_policy(
    is_open: bool,
    capacity: i16,
    booked_count: i16,
    attendee_adults: i16,
    attendee_kids: i16,
    phone: &str,
) -> Result<(), SlotBookingCheckError> {
    if !(1..=4).contains(&attendee_adults) || !(1..=4).contains(&attendee_kids) {
        return Err(SlotBookingCheckError::InvalidAttendees);
    }
    let digits_len = phone.chars().filter(|c| c.is_ascii_digit()).count();
    if digits_len < 7 || digits_len > 20 {
        return Err(SlotBookingCheckError::InvalidPhone);
    }
    if !is_open {
        return Err(SlotBookingCheckError::Closed);
    }
    if capacity <= 0 || booked_count >= capacity {
        return Err(SlotBookingCheckError::Full);
    }
    Ok(())
}

/// Allowed status transitions for tour bookings.
pub fn is_valid_tour_status_transition(current: &str, next: &str) -> bool {
    if current == next {
        return true;
    }
    match (current, next) {
        ("pending", "confirmed" | "cancelled") => true,
        ("confirmed", "cancelled" | "completed" | "no_show") => true,
        _ => false,
    }
}

/// Returns whether a status occupies a slot seat (`pending` or `confirmed`).
pub fn status_occupies_seat(status: &str) -> bool {
    matches!(status, "pending" | "confirmed")
}

/// Checks if a supplied phone_last4 matches the stored booking phone (strict 4 ASCII digits).
pub fn verify_phone_last4(stored_phone: &str, supplied_last4: &str) -> bool {
    let candidate = supplied_last4.trim();
    if candidate.len() != 4 || !candidate.chars().all(|c| c.is_ascii_digit()) {
        return false;
    }
    phone_last4(stored_phone) == candidate
}

/// Generates a unique-format booking code for the given slot date year.
pub fn new_booking_code(slot_date: NaiveDate) -> String {
    let year = chrono::Datelike::year(&slot_date);
    generate_booking_code(year)
}

pub fn new_booking_id() -> Uuid {
    Uuid::now_v7()
}
