"""
Skill-to-Dollar Optimizer — Flask API Server
=============================================
Endpoints:
  GET /health                                     → Status check
  GET /api/job_titles                             → Lista de job titles únicos
  GET /api/experience_levels                      → Niveles de experiencia disponibles
  GET /api/skills?job_title=X&experience_level=Y → Top 10 skills por salario
  GET /api/stats                                  → Estadísticas generales del dataset
"""

import os
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS

# ─── Configuración ────────────────────────────────────────────────────────────
CSV_PATH = os.path.join(os.path.dirname(__file__), "ai_job_dataset.csv")

app = Flask(__name__)
CORS(app)  # Permite peticiones desde el browser (index.html)

# ─── Carga del dataset (una sola vez al arrancar) ─────────────────────────────
print("📂 Cargando dataset...")
try:
    df_global = pd.read_csv(CSV_PATH)
    # Normalizar nombres de columnas (quitar espacios extra)
    df_global.columns = df_global.columns.str.strip()
    print(f"✅ Dataset cargado: {len(df_global):,} registros | Columnas: {list(df_global.columns)}")
except FileNotFoundError:
    print(f"❌ ERROR: No se encontró el archivo '{CSV_PATH}'")
    df_global = pd.DataFrame()

# Mapeo de códigos de experience_level a etiquetas legibles
EXPERIENCE_MAP = {
    "EN": "Entry Level (Junior)",
    "MI": "Mid Level",
    "SE": "Senior Level",
    "EX": "Executive / Director",
}

# ─── Helper: filtrar y rankear skills ─────────────────────────────────────────
def get_skill_ranking(job_title: str, experience_level: str = None, top_n: int = 10):
    """
    Filtra el dataframe, explota la columna required_skills y
    calcula el promedio de salary_usd por habilidad.
    Retorna un dict con el ranking y metadata.
    """
    if df_global.empty:
        return {"error": "Dataset no disponible"}

    df = df_global.copy()

    # Filtro por job_title (case-insensitive)
    df_filtered = df[df["job_title"].str.strip().str.lower() == job_title.strip().lower()]

    if df_filtered.empty:
        return {"error": f"No se encontraron registros para '{job_title}'", "count": 0}

    # Filtro opcional por experience_level
    if experience_level and experience_level.upper() in EXPERIENCE_MAP:
        df_filtered = df_filtered[df_filtered["experience_level"] == experience_level.upper()]
        if df_filtered.empty:
            return {
                "error": f"No hay datos para '{job_title}' con nivel '{experience_level}'",
                "count": 0,
            }

    total_records = len(df_filtered)
    avg_salary_overall = df_filtered["salary_usd"].mean()

    # Explotar skills: "Python, SQL, Docker" → filas separadas
    df_skills = df_filtered.copy()
    df_skills["required_skills"] = df_skills["required_skills"].astype(str).str.split(", ")
    df_exploded = df_skills.explode("required_skills")
    df_exploded["required_skills"] = df_exploded["required_skills"].str.strip()
    df_exploded = df_exploded[df_exploded["required_skills"] != "nan"]

    # Agrupar por skill y calcular métricas
    ranking = (
        df_exploded.groupby("required_skills")["salary_usd"]
        .agg(["mean", "count", "median"])
        .reset_index()
    )
    ranking.columns = ["skill", "avg_salary", "job_count", "median_salary"]
    ranking = ranking.sort_values("avg_salary", ascending=False).head(top_n)
    ranking["avg_salary"] = ranking["avg_salary"].round(0).astype(int)
    ranking["median_salary"] = ranking["median_salary"].round(0).astype(int)

    # Calcular "ROI score" relativo al promedio del mercado
    ranking["roi_score"] = ((ranking["avg_salary"] - avg_salary_overall) / avg_salary_overall * 100).round(1)

    return {
        "job_title": job_title,
        "experience_level": experience_level.upper() if experience_level else "ALL",
        "experience_label": EXPERIENCE_MAP.get(experience_level.upper(), "Todos los niveles") if experience_level else "Todos los niveles",
        "total_records": total_records,
        "overall_avg_salary": round(avg_salary_overall),
        "skills": ranking.to_dict(orient="records"),
    }


# ─── Endpoints ────────────────────────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "ok",
        "records": len(df_global),
        "message": "Skill-to-Dollar Optimizer API is running 🚀",
    })


@app.route("/api/job_titles", methods=["GET"])
def job_titles():
    if df_global.empty:
        return jsonify({"error": "Dataset no disponible"}), 503
    titles = sorted(df_global["job_title"].str.strip().unique().tolist())
    return jsonify({"job_titles": titles, "count": len(titles)})


@app.route("/api/experience_levels", methods=["GET"])
def experience_levels():
    return jsonify({
        "experience_levels": [
            {"code": code, "label": label}
            for code, label in EXPERIENCE_MAP.items()
        ]
    })


@app.route("/api/skills", methods=["GET"])
def skills():
    job_title = request.args.get("job_title", "").strip()
    experience_level = request.args.get("experience_level", "").strip() or None
    top_n = int(request.args.get("top_n", 10))

    if not job_title:
        return jsonify({"error": "El parámetro 'job_title' es requerido"}), 400

    result = get_skill_ranking(job_title, experience_level, top_n)

    if "error" in result:
        return jsonify(result), 404

    return jsonify(result)


@app.route("/api/stats", methods=["GET"])
def stats():
    if df_global.empty:
        return jsonify({"error": "Dataset no disponible"}), 503

    job_counts = df_global["job_title"].value_counts().head(10).to_dict()
    total = len(df_global)
    avg = df_global["salary_usd"].mean()
    max_s = df_global["salary_usd"].max()
    min_s = df_global["salary_usd"].min()

    # Top skills globales
    all_skills = df_global["required_skills"].astype(str).str.split(", ").explode().str.strip()
    top_skills = all_skills.value_counts().head(10).to_dict()

    return jsonify({
        "total_records": total,
        "avg_salary_usd": round(avg),
        "max_salary_usd": int(max_s),
        "min_salary_usd": int(min_s),
        "top_job_titles": job_counts,
        "top_skills_global": top_skills,
    })


# ─── Arranque ─────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    print("🚀 Iniciando Skill-to-Dollar Optimizer API...")
    print("📡 Servidor disponible en: http://localhost:5000")
    print("📊 Endpoints:")
    print("   GET  http://localhost:5000/health")
    print("   GET  http://localhost:5000/api/job_titles")
    print("   GET  http://localhost:5000/api/skills?job_title=Machine+Learning+Engineer")
    print("   GET  http://localhost:5000/api/stats")
    app.run(host="0.0.0.0", port=5000, debug=False)
