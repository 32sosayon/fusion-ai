extends Control
const HORDE = preload("res://horde.gd")
const API = "http://127.0.0.1:8769"
var brief: TextEdit
var prompt: TextEdit
var node_id: LineEdit
var model: LineEdit
var output: RichTextLabel
var preview: TextureRect
var req: HTTPRequest
var status: Label
var job_id := ""
var task_poll: Timer
var cmd := ""
var android_mode := false
var community_busy := false

func title(text: String, size_px: int = 19) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", size_px)
	return label

func action(text: String, handler: Callable) -> Button:
	var button := Button.new()
	button.text = text
	button.custom_minimum_size.y = 40
	button.pressed.connect(handler)
	return button

func _ready() -> void:
	android_mode = OS.has_feature("android") or "--android-smoke" in OS.get_cmdline_user_args()
	var palette := Theme.new()
	palette.default_font_size = 16
	for pair: Array in [["normal","#35264d"],["hover","#594184"],["pressed","#864873"]]:
		var box := StyleBoxFlat.new()
		box.bg_color = Color.html(pair[1])
		box.set_corner_radius_all(7)
		box.content_margin_left = 13
		box.content_margin_right = 13
		palette.set_stylebox(pair[0], "Button", box)
	theme = palette
	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	for side: String in ["left", "right", "top", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 24)
	add_child(margin)
	var layout := VBoxContainer.new()
	layout.add_theme_constant_override("separation", 13)
	margin.add_child(layout)
	var heading := title("ESTUDIO 32   /   PRODUCCIÓN", 31)
	heading.modulate = Color("#efa9ea")
	layout.add_child(heading)
	layout.add_child(title("Guion local · Portadas IA opcionales · @32sosayon" if android_mode else "Imágenes · Video a 24 fps · Guion y cola para @32sosayon", 17))
	var columns := HSplitContainer.new()
	columns.split_offset = 482
	columns.size_flags_vertical = Control.SIZE_EXPAND_FILL
	layout.add_child(columns)
	var left := VBoxContainer.new()
	left.custom_minimum_size.x = 436
	left.add_theme_constant_override("separation", 8)
	columns.add_child(left)
	var right := VBoxContainer.new()
	right.custom_minimum_size.x = 400
	columns.add_child(right)
	left.add_child(title("01   Guion y producción"))
	brief = TextEdit.new()
	brief.custom_minimum_size.y = 78
	brief.text = "Un chico descubre que su reflejo cruza la avenida diez segundos antes que él."
	brief.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	left.add_child(brief)
	var row := HBoxContainer.new()
	left.add_child(row)
	row.add_child(action("Guion y 3 portadas", func(): start("plan", {"topic": brief.text})))
	if not android_mode:
		row.add_child(action("Crear MP4 original", func(): start("render", {"topic": brief.text})))
	if not android_mode:
		model = LineEdit.new()
		model.placeholder_text = "Modelo local de Ollama, opcional"
		left.add_child(model)
		left.add_child(action("Consultar al ayudante IA", func(): start("coach", {"topic": brief.text, "model": model.text})))
	else:
		left.add_child(action("Copiar guion", func(): DisplayServer.clipboard_set(output.text)))
	left.add_child(HSeparator.new())
	left.add_child(title("02   Imagen con IA"))
	prompt = TextEdit.new()
	prompt.custom_minimum_size.y = 70
	prompt.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	prompt.text = "Avenida chilena con lluvia, reflejos magenta, luz de semáforo roja, arte cinematográfico, sin texto"
	left.add_child(prompt)
	if not android_mode:
		node_id = LineEdit.new()
		node_id.text = "6"
		node_id.placeholder_text = "ID del nodo de prompt en el workflow"
		left.add_child(node_id)
		left.add_child(action("Generar imagen con ComfyUI", func(): start("image", {"prompt": prompt.text, "node_id": node_id.text})))
	left.add_child(action("Enviar prompt a AI Horde (externo)", community))
	left.add_child(HSeparator.new())
	left.add_child(action("Ver guías" if android_mode else "Ver guías y cola", func(): start("queue", {})))
	right.add_child(title("RESULTADOS Y PREVISUALIZACIÓN"))
	preview = TextureRect.new()
	preview.custom_minimum_size = Vector2(360, 190)
	preview.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	preview.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	right.add_child(preview)
	output = RichTextLabel.new()
	output.size_flags_vertical = Control.SIZE_EXPAND_FILL
	output.text = "Empieza con «Guion y 3 portadas». Nada se publica desde esta pantalla."
	right.add_child(output)
	status = title("Motor local · Pulsa un botón para empezar")
	status.modulate = Color("#95eee3")
	layout.add_child(status)
	req = HTTPRequest.new()
	req.timeout = 6
	add_child(req)
	req.request_completed.connect(finished)
	task_poll = Timer.new()
	task_poll.wait_time = 1.1
	task_poll.one_shot = true
	add_child(task_poll)
	task_poll.timeout.connect(func(): ask("/jobs/" + job_id))
	if "--android-smoke" in OS.get_cmdline_user_args():
		start("plan", {"topic": "El espejo de la avenida"})
		print(output.text)
		end_smoke.call_deferred(0 if output.text.contains("TRES PORTADAS") else 1)
	if "--smoke" in OS.get_cmdline_user_args():
		start("plan", {"topic": "El espejo de la avenida"})
	if "--smoke-render" in OS.get_cmdline_user_args():
		start("render", {"topic": "Un chico descubre que su reflejo cruza la avenida antes que él."})

func start(kind: String, payload: Dictionary) -> void:
	if android_mode:
		offline(kind, str(payload.get("topic","")))
		return
	if community_busy or not job_id.is_empty() or not cmd.is_empty():
		return
	payload["kind"] = kind
	status.text = "Trabajando: " + kind
	ask("/jobs", payload)

func ask(path: String, payload: Dictionary = {}) -> void:
	cmd = path
	var result: Error
	if payload.is_empty():
		result = req.request(API + path)
	else:
		result = req.request(API + path, ["Content-Type: application/json"], HTTPClient.METHOD_POST, JSON.stringify(payload))
	if result != OK:
		cmd = ""
		job_id = ""
		status.text = "No se pudo conectar al motor local"

func finished(result: int, code: int, _headers: PackedStringArray, bytes: PackedByteArray) -> void:
	var previous := cmd
	cmd = ""
	var raw: Variant = JSON.parse_string(bytes.get_string_from_utf8())
	if result != HTTPRequest.RESULT_SUCCESS or code >= 400 or not raw is Dictionary:
		job_id = ""
		status.text = "No disponible"
		output.text = str(raw.get("error", "Arranca el motor con ./iniciar.sh.")) if raw is Dictionary else "Arranca el motor con ./iniciar.sh."
		if "--smoke" in OS.get_cmdline_user_args() or "--smoke-render" in OS.get_cmdline_user_args(): get_tree().quit(1)
		return
	var data: Dictionary = raw
	if previous == "/jobs":
		job_id = str(data.get("id", ""))
		task_poll.start()
		return
	if data.get("state") == "running":
		task_poll.start()
		return
	job_id = ""
	status.text = "Listo" if data.get("state") == "done" else "Revisa el mensaje"
	output.text = str(data.get("text", data.get("error", "")))
	var local_image := str(data.get("image", ""))
	if not local_image.is_empty() and FileAccess.file_exists(local_image):
		var img := Image.load_from_file(local_image)
		if not img.is_empty():
			preview.texture = ImageTexture.create_from_image(img)
	if "--smoke" in OS.get_cmdline_user_args() or "--smoke-render" in OS.get_cmdline_user_args():
		print(output.text)
		end_smoke.call_deferred(0 if data.get("state") == "done" else 1)


func offline(kind: String, topic: String) -> void:
	if kind == "queue":
		output.text = "GUÍAS DE YOUTUBE

Shorts: https://support.google.com/youtube/answer/11914225
Miniaturas: https://support.google.com/youtube/answer/16391400
IA y recreaciones: https://support.google.com/youtube/answer/14328491

Exporta el guion en el PC para crear MP4 o gestionar la cola."
	else:
		var idea := topic.strip_edges()
		if idea.length() < 5: 
			output.text = "Describe una escena original."
			return
		output.text = idea + "

0:00 ANOMALÍA · Muestra el cambio antes de explicar.
0:02 CONFLICTO · Enfoca un gesto y una pista.
0:05 GIRO · Cambia de plano y revela la relación.
0:09 CIERRE · Resuelve la pregunta inicial.

REFERENCIAS: ciudad nocturna, correr entre luces y revelación en un monitor.

TRES PORTADAS
A · Rostro y acción.
B · Ciudad nocturna y escala.
C · Reflejo o monitor que revela el giro.

No uses hashtags ajenos, material sin derechos ni datos de rendimiento inventados."
		var f := FileAccess.open("user://ultimo-guion.txt", FileAccess.WRITE)
		if f:
			f.store_string(output.text)
	status.text = "Modo local · No se publicó nada"

func community() -> void:
	if community_busy or not job_id.is_empty() or not cmd.is_empty(): return
	var dialog := ConfirmationDialog.new()
	dialog.title = "Generación comunitaria"
	dialog.dialog_text = "El prompt se enviará a AI Horde y sus equipos comunitarios. No incluyas datos privados. Es opcional y puede demorar."
	dialog.ok_button_text = "Enviar prompt"
	add_child(dialog)
	dialog.canceled.connect(dialog.queue_free)
	dialog.confirmed.connect(func():
		dialog.queue_free()
		community_busy = true
		status.text = "AI Horde · Esperando generación"
		var client := HORDE.new()
		var result: Dictionary = await client.generate(self, prompt.text)
		community_busy = false
		status.text = "AI Horde · Listo" if not result.has("error") else "IA comunitaria no disponible"
		output.text = str(result.get("text",result.get("error","")))
		if result.has("img"): preview.texture = ImageTexture.create_from_image(result["img"])
	)
	dialog.popup_centered(Vector2i(480,175))

func end_smoke(code: int) -> void:
	var tree := get_tree()
	await tree.process_frame
	tree.quit(code)
