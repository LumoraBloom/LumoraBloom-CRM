const mongoose = require('mongoose');

const EVENT_TYPES = [
    'Wedding',
    'Reception',
    'Roka Ceremony',
    'Engagement',
    'Corporate Conference',
    'Birthday / Anniversary',
    'Other'
];

const STATUS_TYPES = [
    'New Inquiry',
    'Site Visit Scheduled',
    'Price Quote Sent',
    'Booked / Won',
    'Dead Lead'
];

/**
 * Excel files are typed by humans, so values arrive messy:
 *   "wedding", "WEDDING", " Wedding ", "sangeet", "b'day", "corporate"
 * Instead of rejecting the whole import, we intelligently map them.
 */
function normalizeEvent(value) {
    if (!value) return 'Wedding';
    const v = String(value).trim().toLowerCase().replace(/\s+/g, ' ');

    // Exact (case-insensitive) match first
    const exact = EVENT_TYPES.find(e => e.toLowerCase() === v);
    if (exact) return exact;

    // Fuzzy / keyword mapping
    if (/(wedding|shaadi|shadi|marriage|vivah|pheras|barat|baraat)/.test(v)) return 'Wedding';
    if (/(reception|valima|walima)/.test(v)) return 'Reception';
    if (/(roka|tilak|sagai ceremony)/.test(v)) return 'Roka Ceremony';
    if (/(engagement|ring|sagai|mangni)/.test(v)) return 'Engagement';
    if (/(corporate|conference|seminar|meeting|company|office|mice|product launch|agm)/.test(v)) return 'Corporate Conference';
    if (/(birthday|bday|b'day|anniversary|anniv|first birthday|naming)/.test(v)) return 'Birthday / Anniversary';

    // Anything else we still keep — never lose the lead
    return 'Other';
}

function normalizeStatus(value) {
    if (!value) return 'New Inquiry';
    const v = String(value).trim().toLowerCase().replace(/\s+/g, ' ');

    const exact = STATUS_TYPES.find(s => s.toLowerCase() === v);
    if (exact) return exact;

    if (/(dead|lost|cancel|closed lost|not interested|reject)/.test(v)) return 'Dead Lead';
    if (/(book|won|confirm|closed won|final|advance received)/.test(v)) return 'Booked / Won';
    if (/(quote|quotation|price|proposal|estimate|sent)/.test(v)) return 'Price Quote Sent';
    if (/(visit|site|tour|inspection)/.test(v)) return 'Site Visit Scheduled';

    return 'New Inquiry';
}

const todayStr = () => new Date().toISOString().split('T')[0];

const leadSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Client Name is required'],
        trim: true
    },
    phone: {
        type: String,
        required: [true, 'Contact Number is required'],
        trim: true
    },
    event: {
        type: String,
        enum: EVENT_TYPES,
        default: 'Wedding',
        set: normalizeEvent   // <-- auto-corrects "wedding" -> "Wedding"
    },
    date: {
        type: String, // Stored as YYYY-MM-DD for easy querying and display
        default: ''
    },
    guests: {
        type: Number,
        default: 300
    },
    budget: {
        type: Number,
        default: 500000
    },
    status: {
        type: String,
        enum: STATUS_TYPES,
        default: 'New Inquiry',
        set: normalizeStatus  // <-- auto-corrects "booked" -> "Booked / Won"
    },
    followup: {
        type: String, // Stored as YYYY-MM-DD
        default: todayStr
    },
    remarks: {
        type: String,
        trim: true,
        default: ''
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('Lead', leadSchema);
module.exports.EVENT_TYPES = EVENT_TYPES;
module.exports.STATUS_TYPES = STATUS_TYPES;
module.exports.normalizeEvent = normalizeEvent;
module.exports.normalizeStatus = normalizeStatus;
