"""
Skill-to-Dollar Optimizer — Script de Arranque
===============================================
Verifica dependencias, instala lo necesario y lanza el servidor Flask.
Ejecutar con: python start.py
"""

import subprocess
import sys
import os

REQUIRED_PACKAGES = ["flask", "flask-cors", "pandas"]
CSV_FILE = "ai_job_dataset.csv"
SERVER_FILE = "mcp_server.py"


def check_and_install(packages):
    print("🔍 Verificando dependencias...")
    for package in packages:
        try:
            __import__(package.replace("-", "_"))
            print(f"   ✅ {package} — instalado")
        except ImportError:
            print(f"   ⚙️  Instalando {package}...")
            subprocess.check_call(
                [sys.executable, "-m", "pip", "install", package],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            print(f"   ✅ {package} — instalado exitosamente")


def check_csv():
    if not os.path.exists(CSV_FILE):
        print(f"❌ ERROR: No se encontró '{CSV_FILE}' en el directorio actual.")
        print(f"   Asegúrate de que el archivo esté en: {os.path.abspath(CSV_FILE)}")
        sys.exit(1)
    size_mb = os.path.getsize(CSV_FILE) / (1024 * 1024)
    print(f"✅ Dataset encontrado: {CSV_FILE} ({size_mb:.1f} MB)")


def main():
    print("=" * 60)
    print("   💡 SKILL-TO-DOLLAR OPTIMIZER")
    print("   Servidor de Análisis de Habilidades IA")
    print("=" * 60)
    print()

    # Cambiarse al directorio del script
    script_dir = os.path.dirname(os.path.abspath(__file__))
    os.chdir(script_dir)
    
    check_csv()
    check_and_install(REQUIRED_PACKAGES)

    print()
    print("🚀 Iniciando servidor Flask...")
    print("📊 Abre http://localhost:5000 para ver la API")
    print("🌐 Abre index.html en tu navegador para el Dashboard")
    print("   (Ctrl+C para detener el servidor)")
    print()

    # Lanzar el servidor
    os.execv(sys.executable, [sys.executable, SERVER_FILE])


if __name__ == "__main__":
    main()
