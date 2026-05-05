/**
 * Skill-to-Dollar Optimizer — Express API Server
 * ================================================
 * Endpoints:
 *   GET /health
 *   GET /api/job_titles
 *   GET /api/experience_levels
 *   GET /api/skills?job_title=X&experience_level=Y
 *   GET /api/stats
 */

const express = require("express");
const cors    = require("cors");
const fs      = require("fs");
const path    = require("path");
const { parse } = require("csv-parse/sync");

const app  = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// Serve index.html as static file
app.use(express.static(path.join(__dirname)));

// ─── Load CSV once at startup ───────────────────────────────────────────────
const CSV_PATH = path.join(__dirname, "ai_job_dataset.csv");

let records = [];

try {
  console.log("📂 Cargando dataset...");
  const content = fs.readFileSync(CSV_PATH, "utf-8");
  records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
  // Normalize salary to number
  records = records.map(r => ({
    ...r,
    salary_usd: parseFloat(r.salary_usd) || 0,
  }));
  console.log(`✅ Dataset cargado: ${records.length.toLocaleString()} registros`);
} catch (err) {
  console.error(`❌ Error cargando CSV: ${err.message}`);
}

// ─── Experience level labels ────────────────────────────────────────────────
const EXPERIENCE_MAP = {
  EN: "Entry Level (Junior)",
  MI: "Mid Level",
  SE: "Senior Level",
  EX: "Executive / Director",
};

// ─── Helper: compute skill ranking ─────────────────────────────────────────
function getSkillRanking(jobTitle, experienceLevel = null, topN = 10) {
  if (!records.length) return { error: "Dataset no disponible" };

  // Filter by job_title
  let filtered = records.filter(
    r => r.job_title.trim().toLowerCase() === jobTitle.trim().toLowerCase()
  );

  if (!filtered.length)
    return { error: `No se encontraron registros para "${jobTitle}"`, count: 0 };

  // Optional experience_level filter
  if (experienceLevel && EXPERIENCE_MAP[experienceLevel.toUpperCase()]) {
    filtered = filtered.filter(r => r.experience_level === experienceLevel.toUpperCase());
    if (!filtered.length)
      return {
        error: `No hay datos para "${jobTitle}" con nivel "${experienceLevel}"`,
        count: 0,
      };
  }

  const totalRecords     = filtered.length;
  const overallAvgSalary = filtered.reduce((acc, r) => acc + r.salary_usd, 0) / totalRecords;

  // Explode skills: "Python, SQL, Docker" → individual rows
  const skillMap = {}; // skill → { salarySum, count }

  for (const row of filtered) {
    const skills = (row.required_skills || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    for (const skill of skills) {
      if (!skillMap[skill]) skillMap[skill] = { salarySum: 0, salaryList: [], count: 0 };
      skillMap[skill].salarySum += row.salary_usd;
      skillMap[skill].salaryList.push(row.salary_usd);
      skillMap[skill].count++;
    }
  }

  // Build ranking array
  const ranking = Object.entries(skillMap)
    .map(([skill, { salarySum, salaryList, count }]) => {
      const avg_salary = Math.round(salarySum / count);
      const sorted     = [...salaryList].sort((a, b) => a - b);
      const mid        = Math.floor(sorted.length / 2);
      const median_salary =
        sorted.length % 2 !== 0
          ? sorted[mid]
          : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
      const roi_score = parseFloat(
        (((avg_salary - overallAvgSalary) / overallAvgSalary) * 100).toFixed(1)
      );
      return { skill, avg_salary, median_salary, job_count: count, roi_score };
    })
    .sort((a, b) => b.avg_salary - a.avg_salary)
    .slice(0, topN);

  return {
    job_title:          jobTitle,
    experience_level:   experienceLevel ? experienceLevel.toUpperCase() : "ALL",
    experience_label:   experienceLevel
      ? EXPERIENCE_MAP[experienceLevel.toUpperCase()] || "Todos los niveles"
      : "Todos los niveles",
    total_records:      totalRecords,
    overall_avg_salary: Math.round(overallAvgSalary),
    skills:             ranking,
  };
}

// ─── Routes ────────────────────────────────────────────────────────────────

app.get("/health", (req, res) => {
  res.json({
    status:  "ok",
    records: records.length,
    message: "Skill-to-Dollar Optimizer API is running 🚀",
  });
});

app.get("/api/job_titles", (req, res) => {
  if (!records.length) return res.status(503).json({ error: "Dataset no disponible" });
  const titles = [...new Set(records.map(r => r.job_title.trim()))].sort();
  res.json({ job_titles: titles, count: titles.length });
});

app.get("/api/experience_levels", (req, res) => {
  res.json({
    experience_levels: Object.entries(EXPERIENCE_MAP).map(([code, label]) => ({
      code,
      label,
    })),
  });
});

app.get("/api/skills", (req, res) => {
  const { job_title, experience_level, top_n } = req.query;
  if (!job_title) return res.status(400).json({ error: "El parámetro 'job_title' es requerido" });

  const result = getSkillRanking(job_title, experience_level || null, parseInt(top_n) || 10);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get("/api/stats", (req, res) => {
  if (!records.length) return res.status(503).json({ error: "Dataset no disponible" });

  const total      = records.length;
  const salaries   = records.map(r => r.salary_usd).filter(s => s > 0);
  const avg        = Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length);
  const maxSalary  = Math.max(...salaries);
  const minSalary  = Math.min(...salaries);

  // Top job titles by count
  const titleCounts = {};
  for (const r of records) {
    titleCounts[r.job_title] = (titleCounts[r.job_title] || 0) + 1;
  }
  const topTitles = Object.entries(titleCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .reduce((acc, [k, v]) => ({ ...acc, [k]: v }), {});

  // Top skills globally
  const skillCounts = {};
  for (const r of records) {
    (r.required_skills || "").split(",").map(s => s.trim()).filter(Boolean).forEach(s => {
      skillCounts[s] = (skillCounts[s] || 0) + 1;
    });
  }
  const topSkills = Object.entries(skillCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .reduce((acc, [k, v]) => ({ ...acc, [k]: v }), {});

  res.json({
    total_records:     total,
    avg_salary_usd:    avg,
    max_salary_usd:    maxSalary,
    min_salary_usd:    minSalary,
    top_job_titles:    topTitles,
    top_skills_global: topSkills,
  });
});

// ─── CSV column order (must match the dataset header) ──────────────────────
const CSV_COLUMNS = [
  "job_id","job_title","salary_usd","salary_currency","experience_level",
  "employment_type","company_location","company_size","employee_residence",
  "remote_ratio","required_skills","education_required","years_experience",
  "industry","posting_date","application_deadline","job_description_length",
  "benefits_score","company_name",
];

// Generate next job_id (e.g. AI15001)
function generateJobId() {
  const prefix = "AI";
  const nums   = records.map(r => parseInt((r.job_id || "AI00000").replace(prefix, ""), 10)).filter(n => !isNaN(n));
  const next   = nums.length ? Math.max(...nums) + 1 : 1;
  return prefix + String(next).padStart(5, "0");
}

// Convert a record object to a CSV row string
function toCsvRow(record) {
  return CSV_COLUMNS.map(col => {
    const val = String(record[col] ?? "");
    return val.includes(",") ? `"${val}"` : val;
  }).join(",");
}

// Append a single record to the CSV file and update in-memory array
function appendRecord(record) {
  const row = toCsvRow(record) + "\r\n";
  fs.appendFileSync(CSV_PATH, row, "utf-8");
  records.push({ ...record, salary_usd: parseFloat(record.salary_usd) || 0 });
}

// ─── Data Ingestion Endpoints ────────────────────────────────────────────────

// POST /api/jobs — add a single job record
app.post("/api/jobs", (req, res) => {
  const { job_title, salary_usd, experience_level, required_skills } = req.body;

  if (!job_title || !salary_usd || !experience_level || !required_skills) {
    return res.status(400).json({
      error: "Campos requeridos: job_title, salary_usd, experience_level, required_skills",
    });
  }

  const today = new Date().toISOString().split("T")[0];
  const newRecord = {
    job_id:               generateJobId(),
    job_title:            job_title.trim(),
    salary_usd:           String(parseFloat(salary_usd) || 0),
    salary_currency:      req.body.salary_currency      || "USD",
    experience_level:     experience_level.toUpperCase(),
    employment_type:      req.body.employment_type      || "FT",
    company_location:     req.body.company_location     || "",
    company_size:         req.body.company_size         || "M",
    employee_residence:   req.body.employee_residence   || "",
    remote_ratio:         String(req.body.remote_ratio  ?? 0),
    required_skills:      required_skills.trim(),
    education_required:   req.body.education_required   || "",
    years_experience:     String(req.body.years_experience ?? 0),
    industry:             req.body.industry             || "",
    posting_date:         req.body.posting_date         || today,
    application_deadline: req.body.application_deadline || today,
    job_description_length: String(req.body.job_description_length ?? 0),
    benefits_score:       String(req.body.benefits_score ?? 0),
    company_name:         req.body.company_name         || "",
  };

  appendRecord(newRecord);

  console.log(`➕ Nuevo registro ingresado: ${newRecord.job_id} — ${newRecord.job_title} ($${newRecord.salary_usd})`);
  res.status(201).json({ message: "Registro agregado exitosamente", job_id: newRecord.job_id, total_records: records.length });
});

// POST /api/jobs/bulk — upload CSV text content to bulk-add records
app.post("/api/jobs/bulk", (req, res) => {
  const { csvContent } = req.body;
  if (!csvContent) return res.status(400).json({ error: "Se requiere el campo 'csvContent' con el texto del CSV" });

  let parsed;
  try {
    parsed = parse(csvContent, { columns: true, skip_empty_lines: true, trim: true });
  } catch (err) {
    return res.status(400).json({ error: `Error al parsear CSV: ${err.message}` });
  }

  if (!parsed.length) return res.status(400).json({ error: "El CSV no contiene registros válidos" });

  let added = 0;
  const errors = [];

  for (const [i, row] of parsed.entries()) {
    const title  = row.job_title  || row["job_title"]  || "";
    const salary = row.salary_usd || row["salary_usd"] || "";
    const exp    = row.experience_level || "";
    const skills = row.required_skills  || "";

    if (!title || !salary) {
      errors.push(`Fila ${i + 2}: job_title y salary_usd son requeridos`);
      continue;
    }

    const today = new Date().toISOString().split("T")[0];
    const newRecord = {
      job_id:               generateJobId(),
      job_title:            title.trim(),
      salary_usd:           String(parseFloat(salary) || 0),
      salary_currency:      row.salary_currency      || "USD",
      experience_level:     (exp || "MI").toUpperCase(),
      employment_type:      row.employment_type      || "FT",
      company_location:     row.company_location     || "",
      company_size:         row.company_size         || "M",
      employee_residence:   row.employee_residence   || "",
      remote_ratio:         String(row.remote_ratio  ?? 0),
      required_skills:      skills.trim(),
      education_required:   row.education_required   || "",
      years_experience:     String(row.years_experience || 0),
      industry:             row.industry             || "",
      posting_date:         row.posting_date         || today,
      application_deadline: row.application_deadline || today,
      job_description_length: String(row.job_description_length || 0),
      benefits_score:       String(row.benefits_score || 0),
      company_name:         row.company_name         || "",
    };
    appendRecord(newRecord);
    added++;
  }

  console.log(`📦 Carga masiva: ${added} registros agregados. Total: ${records.length}`);
  res.json({ message: `${added} registros agregados exitosamente`, added, errors, total_records: records.length });
});

// GET /api/export — download the entire in-memory dataset as CSV
app.get("/api/export", (req, res) => {
  const header = CSV_COLUMNS.join(",");
  const rows   = records.map(r => toCsvRow(r));
  const csv    = [header, ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="ai_job_dataset_export.csv"`);
  res.send(csv);
});

// ─── Start ──────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log("");
  console.log("🚀 ════════════════════════════════════════════════");
  console.log("   SKILL-TO-DOLLAR OPTIMIZER — API Server");
  console.log("════════════════════════════════════════════════════");
  console.log(`📡 API:       http://localhost:${PORT}`);
  console.log(`🌐 Dashboard: http://localhost:${PORT}/index.html`);
  console.log("");
  console.log("Endpoints disponibles:");
  console.log(`  GET http://localhost:${PORT}/health`);
  console.log(`  GET http://localhost:${PORT}/api/job_titles`);
  console.log(`  GET http://localhost:${PORT}/api/skills?job_title=Machine+Learning+Engineer`);
  console.log(`  GET http://localhost:${PORT}/api/stats`);
  console.log("════════════════════════════════════════════════════");
  console.log("Ctrl+C para detener el servidor");
  console.log("");
});
