const express = require('express');
const os = require('os');
const path = require('path');
const mysql = require('mysql2/promise');

const app = express();
const PORT = 80;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Create a MySQL connection pool using environment variables
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'webapp_database',
  port: Number(process.env.DB_PORT) || 3306,
  ssl: { rejectUnauthorized: false },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Automatically create the table on server startup
async function initializeDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS visits (
        id INT AUTO_INCREMENT PRIMARY KEY,
        hostname VARCHAR(255) NOT NULL,
        visited_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('Database initialized: visits table is ready.');
  } catch (error) {
    console.error('Database initialization failed:', error.message);
  }
}

initializeDatabase();

// Health check endpoint for the Application Load Balancer (ha-tg)
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({
      status: 'healthy',
      database: 'connected',
      hostname: os.hostname(),
      uptimeSeconds: Math.floor(process.uptime())
    });
  } catch (error) {
    res.status(200).json({
      status: 'healthy',
      database: 'disconnected',
      hostname: os.hostname(),
      error: error.message
    });
  }
});

// API endpoint: record this request in RDS and return total count + recent visits
app.get('/api/status', async (req, res) => {
  const hostname = os.hostname();
  try {
    await pool.query('INSERT INTO visits (hostname) VALUES (?)', [hostname]);
    const [[countRow]] = await pool.query('SELECT COUNT(*) AS totalVisits FROM visits');
    const [recentVisits] = await pool.query(
      'SELECT id, hostname, visited_at FROM visits ORDER BY id DESC LIMIT 5'
    );

    res.json({
      status: 'Healthy',
      database: 'Connected to RDS MySQL',
      hostname,
      uptime: Math.floor(process.uptime()),
      totalVisits: countRow.totalVisits,
      recentVisits
    });
  } catch (error) {
    res.status(500).json({
      status: 'Error',
      database: 'Disconnected',
      hostname,
      error: error.message
    });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT} (${os.hostname()})`);
});
