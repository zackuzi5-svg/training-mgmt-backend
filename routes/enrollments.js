const express = require('express');
const router = express.Router();

// GET enrollments for a course
router.get('/course/:courseId', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const result = await pool.query(`
      SELECT e.*, emp.name AS employee_name, emp.department, emp.email
      FROM enrollments e
      JOIN employees emp ON emp.id = e.employee_id
      WHERE e.course_id = $1
      ORDER BY e.enrolled_at ASC
    `, [req.params.courseId]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST enroll employee
router.post('/', async (req, res) => {
  const pool = req.app.locals.pool;
  const { course_id, employee_id } = req.body;
  try {
    // Check deadline
    const courseRes = await pool.query('SELECT enrollment_deadline, status FROM courses WHERE id=$1', [course_id]);
    const course = courseRes.rows[0];
    if (!course) return res.status(404).json({ error: 'Course not found' });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const deadline = new Date(course.enrollment_deadline);
    if (today > deadline) {
      return res.status(400).json({ error: 'Enrollment deadline has passed. Cannot enroll employee.' });
    }

    if (course.status === 'CANCELLED') {
      return res.status(400).json({ error: 'Cannot enroll in a cancelled course.' });
    }

    const result = await pool.query(`
      INSERT INTO enrollments (course_id, employee_id) VALUES ($1, $2)
      ON CONFLICT (course_id, employee_id) DO NOTHING
      RETURNING *
    `, [course_id, employee_id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'Employee is already enrolled in this course.' });
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE unenroll employee
router.delete('/:id', async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    await pool.query('DELETE FROM enrollments WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
