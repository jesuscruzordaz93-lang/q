import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;
  
  // Use a persistent SQLite database file
  const db = new Database('inventory.db');

  // Initialize DB tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS inventory (
      codigo TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      categoria TEXT,
      stockMinimo INTEGER DEFAULT 0,
      unidad TEXT,
      marcaModelo TEXT,
      talla TEXT,
      ubicacion TEXT
    );

    CREATE TABLE IF NOT EXISTS personnel (
      matricula TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      departamento TEXT,
      puesto TEXT,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigoProducto TEXT,
      matriculaEmpleado TEXT,
      tipo TEXT, -- 'entrada' | 'salida'
      cantidad INTEGER,
      fecha TEXT DEFAULT CURRENT_TIMESTAMP,
      notas TEXT,
      token TEXT
    );
  `);

  app.use(express.json({ limit: '10mb' }));

  // --- API ROUTES ---

  // Get Inventory with dynamic stock calculation
  app.get('/api/inventory', (req, res) => {
    try {
      const rows = db.prepare(`
        SELECT i.*, 
        (SELECT IFNULL(SUM(CASE WHEN tipo = 'entrada' THEN cantidad ELSE -cantidad END), 0) 
         FROM movements WHERE codigoProducto = i.codigo) as stock
        FROM inventory i
      `).all();
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Bulk save inventory
  app.post('/api/inventory/bulk', (req, res) => {
    const { items } = req.body;
    const insert = db.prepare(`
      INSERT OR REPLACE INTO inventory (codigo, nombre, categoria, stockMinimo, unidad, marcaModelo, talla, ubicacion)
      VALUES (@codigo, @nombre, @categoria, @stockMinimo, @unidad, @marcaModelo, @talla, @ubicacion)
    `);
    
    const transaction = db.transaction((items) => {
      for (const item of items) {
        insert.run(item);
      }
    });

    try {
      transaction(items);
      res.json({ success: true, count: items.length });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Personnel API
  app.get('/api/personnel', (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM personnel').all();
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/personnel/bulk', (req, res) => {
    const { items } = req.body;
    const insert = db.prepare(`
      INSERT OR REPLACE INTO personnel (matricula, nombre, departamento, puesto, activo)
      VALUES (@matricula, @nombre, @departamento, @puesto, @activo)
    `);
    
    const transaction = db.transaction((items) => {
      for (const item of items) {
        insert.run(item);
      }
    });

    try {
      transaction(items);
      res.json({ success: true, count: items.length });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Movements API
  app.get('/api/movements', (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM movements ORDER BY fecha DESC').all();
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/movements', (req, res) => {
    const { codigoProducto, matriculaEmpleado, tipo, cantidad, notas, token } = req.body;
    try {
      const result = db.prepare(`
        INSERT INTO movements (codigoProducto, matriculaEmpleado, tipo, cantidad, notas, token)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(codigoProducto, matriculaEmpleado, tipo, cantidad, notas, token);
      res.json({ success: true, id: result.lastInsertRowid });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Delete items
  app.delete('/api/inventory/:codigo', (req, res) => {
    try {
      db.prepare('DELETE FROM inventory WHERE codigo = ?').run(req.params.codigo);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/personnel/:matricula', (req, res) => {
    try {
      db.prepare('DELETE FROM personnel WHERE matricula = ?').run(req.params.matricula);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Clear all data
  app.post('/api/danger/clear', (req, res) => {
    try {
      db.prepare('DELETE FROM movements').run();
      db.prepare('DELETE FROM personnel').run();
      db.prepare('DELETE FROM inventory').run();
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // --- VITE MIDDLEWARE ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/:path*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SQL Industrial Server running on http://localhost:${PORT}`);
  });
}

startServer();
