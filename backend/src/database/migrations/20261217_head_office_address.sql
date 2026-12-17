-- Keep every ProPulse contact audience aligned to the official head office.
-- This intentionally replaces any older locality-only or audience-specific address.
UPDATE contact_settings
SET address = 'Plot No. 56, Hn. 1-101/8, Srinivasa Nilayam, Harsha Chambers, beside BIG C Lane, Sai Nagar, Madhapur, Hyderabad - 500081',
    maps_url = 'https://www.google.com/maps/search/?api=1&query=Plot+No.+56%2C+Hn.+1-101%2F8%2C+Srinivasa+Nilayam%2C+Harsha+Chambers%2C+beside+BIG+C+Lane%2C+Sai+Nagar%2C+Madhapur%2C+Hyderabad+500081',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;

UPDATE contact_audience_settings
SET address = 'Plot No. 56, Hn. 1-101/8, Srinivasa Nilayam, Harsha Chambers, beside BIG C Lane, Sai Nagar, Madhapur, Hyderabad - 500081',
    maps_url = 'https://www.google.com/maps/search/?api=1&query=Plot+No.+56%2C+Hn.+1-101%2F8%2C+Srinivasa+Nilayam%2C+Harsha+Chambers%2C+beside+BIG+C+Lane%2C+Sai+Nagar%2C+Madhapur%2C+Hyderabad+500081',
    updated_at = CURRENT_TIMESTAMP
WHERE audience IN ('website', 'users', 'professionals', 'lead_partners', 'common');
