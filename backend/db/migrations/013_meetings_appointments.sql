-- Meetings and Appointments: two separate sections under "My work".
-- Meetings: group/team discussions with agenda, participants, online/in-person mode, meeting link/location, start/end time, and minutes.
-- Appointments: 1-on-1 or provider/client bookings with person name, contact info, venue, scheduled time, duration, and confirmation status.

CREATE TABLE meetings (
  id BINARY(16) PRIMARY KEY,
  user_id BINARY(16) NOT NULL,
  organization_id BINARY(16) NULL,
  title VARCHAR(200) NOT NULL,
  agenda TEXT NULL,
  mode ENUM('ONLINE','IN_PERSON') NOT NULL DEFAULT 'ONLINE',
  meeting_link VARCHAR(500) NULL,
  location VARCHAR(250) NULL,
  participants_json JSON NOT NULL,
  start_at DATETIME(3) NOT NULL,
  end_at DATETIME(3) NOT NULL,
  status ENUM('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX ix_meetings_user_start (user_id, start_at),
  INDEX ix_meetings_org_start (organization_id, start_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE appointments (
  id BINARY(16) PRIMARY KEY,
  user_id BINARY(16) NOT NULL,
  organization_id BINARY(16) NULL,
  title VARCHAR(200) NOT NULL,
  with_person VARCHAR(200) NOT NULL,
  contact_info VARCHAR(200) NULL,
  venue VARCHAR(250) NULL,
  scheduled_at DATETIME(3) NOT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  status ENUM('PENDING','CONFIRMED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX ix_appointments_user_time (user_id, scheduled_at),
  INDEX ix_appointments_org_time (organization_id, scheduled_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
