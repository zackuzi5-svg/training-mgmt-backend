require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

// DB Connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false,
});

// Make pool available to routes
app.locals.pool = pool;

// Routes
const coursesRouter = require('./routes/courses');
const enrollmentsRouter = require('./routes/enrollments');
const employeesRouter = require('./routes/employees');

app.use('/api/courses', coursesRouter);
app.use('/api/enrollments', enrollmentsRouter);
app.use('/api/employees', employeesRouter);

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// Init DB and start server
async function initDB() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS employees (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        department VARCHAR(100) NOT NULL,
        email VARCHAR(150) UNIQUE NOT NULL
      );

      CREATE TABLE IF NOT EXISTS courses (
        id SERIAL PRIMARY KEY,
        course_code VARCHAR(50) UNIQUE NOT NULL,
        course_name VARCHAR(200) NOT NULL,
        course_type VARCHAR(10) NOT NULL CHECK (course_type IN ('PAID', 'UNPAID')),
        institute VARCHAR(200) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        course_cost NUMERIC(10,2) DEFAULT 0,
        enrollment_deadline DATE NOT NULL,
        description TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'CREATED',
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS enrollments (
        id SERIAL PRIMARY KEY,
        course_id INT REFERENCES courses(id) ON DELETE CASCADE,
        employee_id INT REFERENCES employees(id) ON DELETE CASCADE,
        enrolled_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(course_id, employee_id)
      );

      CREATE TABLE IF NOT EXISTS course_approvals (
        id SERIAL PRIMARY KEY,
        course_id INT REFERENCES courses(id) ON DELETE CASCADE UNIQUE,
        decision VARCHAR(10) NOT NULL CHECK (decision IN ('APPROVE', 'REJECT')),
        approved_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS course_feedback (
        id SERIAL PRIMARY KEY,
        course_id INT REFERENCES courses(id) ON DELETE CASCADE,
        employee_id INT REFERENCES employees(id) ON DELETE CASCADE,
        attendance_status VARCHAR(20) NOT NULL CHECK (attendance_status IN ('ATTENDED', 'NOT_ATTENDED')),
        total_marks INT,
        obtained_marks INT,
        feedback_text TEXT,
        submitted_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(course_id, employee_id)
      );

      CREATE TABLE IF NOT EXISTS finance_requests (
        id SERIAL PRIMARY KEY,
        course_id INT REFERENCES courses(id) ON DELETE CASCADE UNIQUE,
        total_cost NUMERIC(10,2) NOT NULL,
        employee_count INT NOT NULL,
        unit_cost NUMERIC(10,2) NOT NULL,
        sent_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Seed employees if none exist
    const { rowCount } = await client.query('SELECT 1 FROM employees LIMIT 1');
    if (rowCount === 0) {
      await client.query(`
        INSERT INTO employees (name, department, email) VALUES
        ('Ahmed Khan', 'IT', 'ahmed.khan@company.com'),
        ('Sara Malik', 'HR', 'sara.malik@company.com'),
        ('Bilal Raza', 'Finance', 'bilal.raza@company.com'),
        ('Fatima Noor', 'Operations', 'fatima.noor@company.com'),
        ('Usman Tariq', 'IT', 'usman.tariq@company.com'),
        ('Ayesha Siddiqui', 'Marketing', 'ayesha.s@company.com'),
        ('Zain Abbas', 'Finance', 'zain.abbas@company.com'),
        ('Hira Baig', 'HR', 'hira.baig@company.com'),
        ('Kamran Javed', 'Operations', 'kamran.j@company.com'),
        ('Nadia Shah', 'Marketing', 'nadia.shah@company.com')
      `);
      console.log('Seeded 10 mock employees');
    }

    console.log('Database initialized successfully');
  } finally {
    client.release();
  }
}

const PORT = process.env.PORT || 5000;
initDB()
  .then(() => {
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch(err => {
    console.error('DB init failed:', err);
    process.exit(1);
  });
