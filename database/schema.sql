-- This file is a copy of backend/src/database/schema.sql
-- Users Table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(20) UNIQUE,
    role VARCHAR(20) DEFAULT 'customer' CHECK (role IN ('admin', 'salesman', 'customer')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Products Table
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    code VARCHAR(100) UNIQUE NOT NULL,
    rent_per_day DECIMAL(10, 2) NOT NULL,
    category VARCHAR(100),
    description TEXT,
    availability BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Bookings Table
CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(20),
    customer_address TEXT,
    booking_date DATE NOT NULL,
    booked_from DATE NOT NULL,
    booked_to DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled')),
    total_amount DECIMAL(10, 2),
    paid_amount DECIMAL(10, 2) DEFAULT 0,
    due_amount DECIMAL(10, 2),
    payment_status VARCHAR(20) DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Booking Products Junction Table (Many-to-Many)
CREATE TABLE IF NOT EXISTS booking_products (
    id SERIAL PRIMARY KEY,
    booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Complaints Table
CREATE TABLE IF NOT EXISTS complaints (
    id SERIAL PRIMARY KEY,
    booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
    raised_by VARCHAR(255) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'resolved', 'closed')),
    assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Feedback Table
CREATE TABLE IF NOT EXISTS feedback (
    id SERIAL PRIMARY KEY,
    booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
    feedback_by VARCHAR(255) NOT NULL,
    rating INTEGER CHECK (rating >= 1 AND rating <= 5),
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Measurement Templates Table
CREATE TABLE IF NOT EXISTS measurement_templates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    fields JSONB NOT NULL DEFAULT '[]',
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Product Categories & Types Tables
CREATE TABLE IF NOT EXISTS product_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_types (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    category_id INTEGER REFERENCES product_categories(id) ON DELETE SET NULL,
    size_type VARCHAR(20) NOT NULL DEFAULT 'standard' CHECK (size_type IN ('numeric', 'standard', 'fancy', 'none')),
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    measurement_template_id INTEGER REFERENCES measurement_templates(id) ON DELETE SET NULL,
    code_prefix VARCHAR(10) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, category_id)
);

-- Owner Drawings Table
CREATE TABLE IF NOT EXISTS owner_drawings (
    id SERIAL PRIMARY KEY,
    amount INTEGER NOT NULL CHECK (amount > 0),
    description TEXT,
    drawing_date DATE NOT NULL DEFAULT CURRENT_DATE,
    recorded_by VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Customer Measurement Profiles Table
CREATE TABLE IF NOT EXISTS customer_measurement_profiles (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_type_name VARCHAR(100) NOT NULL,
    measurement_template_id INTEGER REFERENCES measurement_templates(id) ON DELETE SET NULL,
    measurements JSONB NOT NULL,
    source_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
    source_booking_product_id INTEGER REFERENCES booking_products(id) ON DELETE SET NULL,
    source_product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    source_product_code VARCHAR(100),
    source_product_image TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_products_code ON products(code);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(booked_from, booked_to);
CREATE INDEX IF NOT EXISTS idx_booking_products_booking ON booking_products(booking_id);
CREATE INDEX IF NOT EXISTS idx_booking_products_product ON booking_products(product_id);
CREATE INDEX IF NOT EXISTS idx_cmp_user_id ON customer_measurement_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_cmp_user_product_type ON customer_measurement_profiles(user_id, product_type_name);
CREATE INDEX IF NOT EXISTS idx_cmp_created_at ON customer_measurement_profiles(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_types_category_id ON product_types(category_id);
CREATE INDEX IF NOT EXISTS idx_product_types_measurement_template_id ON product_types(measurement_template_id);
CREATE INDEX IF NOT EXISTS idx_owner_drawings_date ON owner_drawings(drawing_date);

