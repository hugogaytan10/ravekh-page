# Colecciones Postman de Ravekh

Importa estos tres archivos desde **Postman → Import → Files**:

1. `ravekh-local.postman_environment.json`
2. `catalog.postman_collection.json`
3. `loyalty.postman_collection.json`

Selecciona el entorno **Ravekh Local** y completa únicamente las variables necesarias para cada request. `token`, contraseñas e IDs destructivos se entregan vacíos para no guardar secretos ni ejecutar cambios por accidente.

La carpeta **Legacy / no activo** de Catalog conserva dos rutas presentes en el código, pero no las trata como contrato funcional: el `GET` devolvió `404` durante la revisión y el `POST` no tiene consumidores en la UI actual.

Los requests marcados como **DESTRUCTIVO** eliminan datos. Los requests de creación, canje, checkout y pedidos también tienen efectos reales.
