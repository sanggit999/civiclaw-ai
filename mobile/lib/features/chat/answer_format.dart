import 'package:material_ui/material_ui.dart';

/// Phần Markdown model hay trả về: tiêu đề, gạch đầu dòng, **đậm**.
/// Cú pháp khác (và dấu ** lẻ) giữ nguyên là chữ thường.
final _heading = RegExp(r'^#{1,6}\s+(.*)$', multiLine: true);
final _bullet = RegExp(r'^([ \t]*)[*-][ \t]+', multiLine: true);
final _bold = RegExp(r'\*\*(.+?)\*\*');

/// Đổi câu trả lời thành các đoạn chữ đã định dạng, không còn ký hiệu Markdown
List<TextSpan> formatAnswer(String source) {
  final text = source
      .replaceAllMapped(_heading, (m) => '**${m[1]!.replaceAll('**', '')}**')
      .replaceAllMapped(_bullet, (m) => '${m[1]}• ');

  final spans = <TextSpan>[];
  var end = 0;
  for (final match in _bold.allMatches(text)) {
    spans
      ..add(TextSpan(text: text.substring(end, match.start)))
      ..add(TextSpan(text: match[1], style: const TextStyle(fontWeight: FontWeight.bold)));
    end = match.end;
  }
  return spans..add(TextSpan(text: text.substring(end)));
}

/// Lấy [count] ký tự hiển thị đầu tiên, giữ nguyên định dạng và không xẻ đôi emoji
List<TextSpan> takeSpans(List<TextSpan> spans, int count) {
  final taken = <TextSpan>[];
  var left = count;
  for (final span in spans) {
    if (left <= 0) break;
    final chars = span.text!.characters;
    taken.add(TextSpan(text: chars.take(left).toString(), style: span.style));
    left -= chars.length;
  }
  return taken;
}
