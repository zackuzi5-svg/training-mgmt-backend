const express = require('express');
const router = express.Router();

// GET all courses
router.get('/', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const result = await pool.query(`
      SELECT c.*,
        COUNT(DISTINCT e.id) AS enrolled_count,
        ca.decision AS approval_decision
      FROM courses c
      LEFT JOIN enrollments e ON e.course_id = c.id
      LEFT JOIN course_approvals ca ON ca.course_id = c.id
      GROUP BY c.id, ca.decision
      ORDER BY c.created_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// GET single course
router.get('/:id', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const result = await pool.query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Course not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create course
router.post('/', async (req, res) => {
  const pool = req.app.locals.pool;
  const {
    course_code, course_name, course_type, institute,
    start_date, end_date, course_cost, enrollment_deadline, description
  } = req.body;
  try {
    const result = await pool.query(`
      INSERT INTO courses (course_code, course_name, course_type, institute, start_date, end_date, course_cost, enrollment_deadline, description, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CREATED')
      RETURNING *
    `, [course_code, course_name, course_type, institute, start_date, end_date, course_cost || 0, enrollment_deadline, description]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update course
router.put('/:id', async (req, res) => {
  const pool = req.app.locals.pool;
  const {
    course_code, course_name, course_type, institute,
    start_date, end_date, course_cost, enrollment_deadline, description
  } = req.body;
  try {
    const result = await pool.query(`
      UPDATE courses SET
        course_code=$1, course_name=$2, course_type=$3, institute=$4,
        start_date=$5, end_date=$6, course_cost=$7, enrollment_deadline=$8, description=$9
      WHERE id=$10 RETURNING *
    `, [course_code, course_name, course_type, institute, start_date, end_date, course_cost || 0, enrollment_deadline, description, req.params.id]);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH cancel course
router.patch('/:id/cancel', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    await pool.query("UPDATE courses SET status='CANCELLED' WHERE id=$1", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST approve/reject course
router.post('/:id/approve', async (req, res) => {
  const pool = req.app.locals.pool;
  const { decision } = req.body;
  try {
    await pool.query(`
      INSERT INTO course_approvals (course_id, decision) VALUES ($1, $2)
      ON CONFLICT (course_id) DO UPDATE SET decision=$2, approved_at=NOW()
    `, [req.params.id, decision]);

    const newStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    await pool.query("UPDATE courses SET status=$1 WHERE id=$2", [newStatus, req.params.id]);
    res.json({ success: true, status: newStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET feedback for a course
router.get('/:id/feedback', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const result = await pool.query(`
      SELECT cf.*, e.name AS employee_name
      FROM course_feedback cf
      JOIN employees e ON e.id = cf.employee_id
      WHERE cf.course_id = $1
    `, [req.params.id]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST submit feedback
router.post('/:id/feedback', async (req, res) => {
  const pool = req.app.locals.pool;
  const { employee_id, attendance_status, total_marks, obtained_marks, feedback_text } = req.body;
  try {
    await pool.query(`
      INSERT INTO course_feedback (course_id, employee_id, attendance_status, total_marks, obtained_marks, feedback_text)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (course_id, employee_id) DO UPDATE SET
        attendance_status=$3, total_marks=$4, obtained_marks=$5, feedback_text=$6, submitted_at=NOW()
    `, [req.params.id, employee_id, attendance_status, total_marks || null, obtained_marks || null, feedback_text]);

    // Check if all enrolled gave feedback, if so mark course COMPLETED
    const enrolled = await pool.query('SELECT COUNT(*) FROM enrollments WHERE course_id=$1', [req.params.id]);
    const feedbackGiven = await pool.query('SELECT COUNT(*) FROM course_feedback WHERE course_id=$1', [req.params.id]);
    if (parseInt(enrolled.rows[0].count) > 0 && parseInt(enrolled.rows[0].count) === parseInt(feedbackGiven.rows[0].count)) {
      await pool.query("UPDATE courses SET status='COMPLETED' WHERE id=$1", [req.params.id]);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST send to finance
router.post('/:id/send-to-finance', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const courseRes = await pool.query('SELECT * FROM courses WHERE id=$1', [req.params.id]);
    const course = courseRes.rows[0];
    const enrollRes = await pool.query('SELECT COUNT(*) FROM enrollments WHERE course_id=$1', [req.params.id]);
    const empCount = parseInt(enrollRes.rows[0].count);
    const totalCost = empCount * parseFloat(course.course_cost);

    await pool.query(`
      INSERT INTO finance_requests (course_id, total_cost, employee_count, unit_cost)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (course_id) DO UPDATE SET total_cost=$2, employee_count=$3, unit_cost=$4, sent_at=NOW()
    `, [req.params.id, totalCost, empCount, course.course_cost]);

    await pool.query("UPDATE courses SET status='SENT_TO_FINANCE' WHERE id=$1", [req.params.id]);
    res.json({ success: true, total_cost: totalCost, employee_count: empCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET finance details
router.get('/:id/finance', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const result = await pool.query('SELECT * FROM finance_requests WHERE course_id=$1', [req.params.id]);
    res.json(result.rows[0] || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
