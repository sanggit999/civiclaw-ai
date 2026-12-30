import 'dart:convert';

class SseEvent {
  const SseEvent(this.event, this.data);
  final String event;
  final String data;
}

/// Chuyển luồng byte thành sự kiện SSE; giải mã UTF-8 trước nên chunk cắt giữa ký tự không sao
Stream<SseEvent> parseSse(Stream<List<int>> bytes) async* {
  var event = 'message';
  final data = <String>[];
  await for (final line in utf8.decoder.bind(bytes).transform(const LineSplitter())) {
    if (line.isEmpty) {
      if (data.isNotEmpty) yield SseEvent(event, data.join('\n'));
      event = 'message';
      data.clear();
    } else if (line.startsWith('event:')) {
      event = line.substring(6).trim();
    } else if (line.startsWith('data:')) {
      data.add(line.substring(5).trimLeft());
    }
  }
}
