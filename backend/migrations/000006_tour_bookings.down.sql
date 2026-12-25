DROP TABLE IF EXISTS tour_bookings;

ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS fk_calendar_events_linked_tour_slot;

DROP TABLE IF EXISTS tour_slots;
