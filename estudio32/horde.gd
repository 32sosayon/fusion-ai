extends RefCounted
const BASE = "https://aihorde.net/api/v2"

func _json(parent: Node, subpath: String, data: Dictionary = {}) -> Dictionary:
	var http := HTTPRequest.new()
	http.timeout = 18
	http.max_redirects = 0
	http.body_size_limit = 6500000
	parent.add_child(http)
	var headers := PackedStringArray(["Client-Agent: Estudio32:0.1:github.com/32sosayon"])
	var status: Error
	if data.is_empty():
		status = http.request(BASE + subpath, headers)
	else:
		headers.append("apikey: 0000000000")
		headers.append("Content-Type: application/json")
		status = http.request(BASE + subpath, headers, HTTPClient.METHOD_POST, JSON.stringify(data))
	if status != OK:
		http.queue_free()
		return {"error": "No se pudo abrir la conexión TLS con AI Horde."}
	var response: Array = await http.request_completed
	http.queue_free()
	var parsed: Variant = JSON.parse_string(response[3].get_string_from_utf8())
	if response[0] != HTTPRequest.RESULT_SUCCESS or response[1] >= 400:
		return {"error": "AI Horde no aceptó la solicitud (HTTP %s). Puede haber cola o límite de uso." % response[1]}
	return parsed if parsed is Dictionary else {"error": "Respuesta inesperada de AI Horde."}

func generate(parent: Node, text: String) -> Dictionary:
	var message := text.strip_edges()
	if message.length() < 5 or message.length() > 400:
		return {"error": "Escribe un prompt de entre 5 y 400 caracteres."}
	var begin := await _json(parent, "/generate/async", {"prompt":message, "nsfw":false,
		"params":{"width":512,"height":512,"n":1,"steps":20}, "r2":false})
	if begin.has("error"): return begin
	var job := str(begin.get("id",""))
	var expression := RegEx.create_from_string("^[0-9a-fA-F-]{25,64}$")
	if expression.search(job) == null: return {"error":"AI Horde no devolvió un ID válido."}
	for iteration: int in range(60):
		await parent.get_tree().create_timer(4.0).timeout
		var check := await _json(parent, "/generate/check/" + job)
		if check.has("error"): return check
		if check.get("faulted", false): return {"error":"La generación falló en AI Horde."}
		if not check.get("done", false): continue
		var detail := await _json(parent, "/generate/status/" + job)
		if detail.has("error"): return detail
		var list: Array = detail.get("generations", [])
		if list.is_empty(): return {"error":"AI Horde no devolvió una imagen."}
		var value := str(list[0].get("img",""))
		if value.begins_with("https://") or value.length() > 6500000:
			return {"error":"AI Horde devolvió un enlace remoto en vez de la imagen directa. No se descargó."}
		var buffer: PackedByteArray = Marshalls.base64_to_raw(value)
		var img := Image.new()
		if img.load_webp_from_buffer(buffer) != OK and img.load_png_from_buffer(buffer) != OK and img.load_jpg_from_buffer(buffer) != OK:
			return {"error":"El servidor devolvió un formato de imagen no reconocido."}
		var path := "user://horde-%d.jpg" % Time.get_unix_time_from_system()
		if img.save_jpg(path, 0.92) != OK: return {"error":"No se pudo guardar la imagen en este equipo."}
		return {"text":"Imagen recibida de AI Horde. Guardada en almacenamiento de la app.", "img":img}
	return {"error":"AI Horde sigue en cola. No se garantiza tiempo en el servicio comunitario."}
