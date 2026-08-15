/**
 * Lumora Bloom Banquet CRM - MongoDB Backend Server
 * Raj Nagar Extension, Ghaziabad / Delhi NCR
 * 
 * Instructions to run:
 * 1. Install dependencies: `npm install`
 * 2. Set your MongoDB URI in .env or replace MONGODB_URI below
 * 3. Run the server: `npm start`
 */

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const os = require('os');
const Lead = require('./models/Lead');
const Task = require('./models/Task');

const app = express();
const PORT = process.env.PORT || 5000;

// Helper function to detect local Wi-Fi / LAN IPv4 Address
function getLocalIp() {
    const interfaces = os.networkInterfaces();
    for (const devName in interfaces) {
        const iface = interfaces[devName];
        for (let i = 0; i < iface.length; i++) {
            const alias = iface[i];
            if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal) {
                return alias.address;
            }
        }
    }
    return 'localhost';
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lumora_bloom_crm';

mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
    serverSelectionTimeoutMS: 8000
})
.then(() => console.log('🌟 Successfully connected to Lumora Bloom MongoDB Database!'))
.catch(err => {
    console.error('❌ MongoDB Connection Error:', err.message);
    console.log('💡 Note: If running without a local MongoDB instance, configure your Atlas connection string in .env');
});

// Helper: is the database actually live right now?
const isDbLive = () => mongoose.connection.readyState === 1;

/**
 * GUARD: every /api route below must have a LIVE database.
 * Without this, the CRM silently fell back to browser localStorage,
 * so leads imported on one device never appeared on another device.
 */
app.use('/api', (req, res, next) => {
    if (req.path === '/network-info' || req.path === '/health') return next();
    if (!isDbLive()) {
        return res.status(503).json({
            success: false,
            dbConnected: false,
            error: 'MongoDB is not connected. Check your MONGODB_URI environment variable and MongoDB Atlas Network Access (0.0.0.0/0).'
        });
    }
    next();
});

// Health check — tells the frontend the TRUE database state
app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        dbConnected: isDbLive(),
        state: ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState] || 'unknown',
        dbName: mongoose.connection.name || null
    });
});

// Multer setup for Excel File Imports
const upload = multer({ dest: 'uploads/' });

// ==========================================
// REST API ENDPOINTS FOR BANQUET CRM
// ==========================================

/**
 * 0. GET /api/network-info
 * Returns server LAN IP address so frontend can generate Mobile QR Code
 */
app.get('/api/network-info', (req, res) => {
    const ip = getLocalIp();
    res.status(200).json({
        success: true,
        ip: ip,
        port: PORT,
        url: `http://${ip}:${PORT}`
    });
});

/**
 * 1. GET /api/leads
 * Fetch all leads with optional filtering
 */
app.get('/api/leads', async (req, res) => {
    try {
        const { status, event, search } = req.query;
        let query = {};

        if (status && status !== 'ALL') {
            query.status = status;
        }
        if (event && event !== 'ALL') {
            query.event = event;
        }
        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { phone: { $regex: search, $options: 'i' } },
                { remarks: { $regex: search, $options: 'i' } }
            ];
        }

        const leads = await Lead.find(query).sort({ createdAt: -1 });
        res.status(200).json({ success: true, count: leads.length, data: leads });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * 2. GET /api/leads/today-followups
 */
app.get('/api/leads/today-followups', async (req, res) => {
    try {
        const todayStr = new Date().toISOString().split('T')[0];
        const calls = await Lead.find({
            status: { $nin: ['Dead Lead', 'Booked / Won'] },
            followup: { $lte: todayStr }
        }).sort({ followup: 1 });

        res.status(200).json({ success: true, count: calls.length, data: calls });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * 3. POST /api/leads
 */
app.post('/api/leads', async (req, res) => {
    try {
        const newLead = await Lead.create(req.body);
        res.status(201).json({ success: true, message: 'Banquet lead created successfully!', data: newLead });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

/**
 * 4. PUT /api/leads/:id
 */
app.put('/api/leads/:id', async (req, res) => {
    try {
        const updatedLead = await Lead.findByIdAndUpdate(req.params.id, req.body, {
            new: true,
            runValidators: true
        });
        if (!updatedLead) {
            return res.status(404).json({ success: false, error: 'Lead not found in database' });
        }
        res.status(200).json({ success: true, message: 'Lead updated successfully!', data: updatedLead });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

/**
 * 5. DELETE /api/leads/:id
 */
app.delete('/api/leads/:id', async (req, res) => {
    try {
        const deleted = await Lead.findByIdAndDelete(req.params.id);
        if (!deleted) {
            return res.status(404).json({ success: false, error: 'Lead not found' });
        }
        res.status(200).json({ success: true, message: 'Lead deleted from database' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * 6. POST /api/leads/import
 */
app.post('/api/leads/import', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please upload an Excel or CSV file' });
        }

        const workbook = XLSX.readFile(req.file.path);
        const sheetName = workbook.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);

        if (rows.length === 0) {
            return res.status(400).json({ success: false, error: 'No data found in uploaded file' });
        }

        // Case-insensitive, space-insensitive column lookup.
        // Works with "Name", "name", "NAME", "Client Name", " Contact Number " etc.
        const pick = (row, ...names) => {
            const map = {};
            Object.keys(row).forEach(k => {
                map[String(k).trim().toLowerCase().replace(/[\s._-]+/g, '')] = row[k];
            });
            for (const n of names) {
                const key = String(n).trim().toLowerCase().replace(/[\s._-]+/g, '');
                if (map[key] !== undefined && map[key] !== null && String(map[key]).trim() !== '') {
                    return map[key];
                }
            }
            return undefined;
        };

        // Excel stores dates as serial numbers sometimes — convert everything to YYYY-MM-DD
        const toDateStr = (val) => {
            if (val === undefined || val === null || val === '') return '';
            if (typeof val === 'number') {
                const d = new Date(Math.round((val - 25569) * 86400 * 1000));
                return isNaN(d) ? '' : d.toISOString().split('T')[0];
            }
            const s = String(val).trim();
            const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
            if (dmy) {
                let [, d, m, y] = dmy;
                if (y.length === 2) y = '20' + y;
                return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            }
            const parsed = new Date(s);
            if (!isNaN(parsed)) return parsed.toISOString().split('T')[0];
            return s;
        };

        const toNum = (val, fallback) => {
            if (val === undefined || val === null || val === '') return fallback;
            const n = parseInt(String(val).replace(/[^\d.-]/g, ''), 10);
            return isNaN(n) ? fallback : n;
        };

        const today = new Date().toISOString().split('T')[0];
        const skipped = [];

        const leadsToInsert = [];
        rows.forEach((r, idx) => {
            const name = pick(r, 'Name', 'Client Name', 'Customer Name', 'Guest Name', 'Party Name');
            const phone = pick(r, 'Contact Number', 'Phone', 'Contact', 'Mobile', 'Mobile Number', 'Phone Number', 'Number', 'Contact No');

            if (!name || !phone) {
                skipped.push(`Row ${idx + 2}: missing ${!name ? 'Name' : 'Contact Number'}`);
                return;
            }

            leadsToInsert.push({
                name: String(name).trim(),
                phone: String(phone).replace(/\.0$/, '').trim(),
                // model setters auto-fix casing: "wedding" -> "Wedding"
                event: pick(r, 'Event Type', 'Event', 'Function', 'Function Type', 'Occasion') || 'Wedding',
                date: toDateStr(pick(r, 'Event Date', 'Date', 'Function Date', 'Booking Date')),
                guests: toNum(pick(r, 'Guests', 'Guest Count', 'Pax', 'No of Guests', 'Guest'), 300),
                budget: toNum(pick(r, 'Budget', 'Estimated Budget', 'Budget (INR)', 'Amount'), 500000),
                status: pick(r, 'Status', 'Lead Status', 'Stage') || 'New Inquiry',
                followup: toDateStr(pick(r, 'Follow-up Date', 'Followup', 'Follow up', 'Next Follow-up Date', 'Follow Up Date')) || today,
                remarks: String(pick(r, 'Remarks', 'Notes', 'Comment', 'Comments', 'Requirement') || 'Imported via Excel upload').trim()
            });
        });

        if (leadsToInsert.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'No valid rows found. Every row needs at least a Name and a Contact Number.',
                skipped
            });
        }

        // ordered:false => one bad row will NOT abort the whole import
        let inserted = [];
        try {
            inserted = await Lead.insertMany(leadsToInsert, { ordered: false });
        } catch (bulkErr) {
            inserted = bulkErr.insertedDocs || [];
            if (bulkErr.writeErrors) {
                bulkErr.writeErrors.forEach(we => {
                    skipped.push(`Row ${(we.index ?? 0) + 2}: ${we.errmsg || we.err?.errmsg || 'validation failed'}`);
                });
            } else if (inserted.length === 0) {
                throw bulkErr;
            }
        }

        res.status(201).json({
            success: true,
            message: `Successfully imported ${inserted.length} banquet leads into MongoDB!`,
            imported: inserted.length,
            skippedCount: skipped.length,
            skipped: skipped.slice(0, 15),
            data: inserted
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ==========================================
// TASKS REST API ENDPOINTS
// ==========================================

app.get('/api/tasks', async (req, res) => {
    try {
        const tasks = await Task.find().sort({ createdAt: -1 });
        res.status(200).json({ success: true, count: tasks.length, data: tasks });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/tasks', async (req, res) => {
    try {
        const newTask = await Task.create(req.body);
        res.status(201).json({ success: true, data: newTask });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

app.put('/api/tasks/:id', async (req, res) => {
    try {
        const updatedTask = await Task.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.status(200).json({ success: true, data: updatedTask });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

app.delete('/api/tasks/:id', async (req, res) => {
    try {
        await Task.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * 7. GET /
 * Serve the standalone CRM Web Dashboard
 */
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'lumora_bloom_crm.html'));
});

// Start Server
app.listen(PORT, () => {
    const localIp = getLocalIp();
    console.log(`\n===================================================================`);
    console.log(`🚀 Lumora Bloom Banquet CRM Backend Server Running!`);
    console.log(`💻 Local Computer Access:  http://localhost:${PORT}`);
    console.log(`📱 Mobile / Wi-Fi Access:  http://${localIp}:${PORT}`);
    console.log(`👉 Type the mobile link above into ANY phone on your Wi-Fi!`);
    console.log(`===================================================================\n`);
});
