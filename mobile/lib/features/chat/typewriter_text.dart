import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../config.dart';
import 'answer_format.dart';

/// Hiện dần câu trả lời đã kiểm chứng; chạm để hiện hết
class TypewriterText extends StatefulWidget {
  const TypewriterText({super.key, required this.text, required this.onDone});

  final String text;
  final VoidCallback onDone;

  @override
  State<TypewriterText> createState() => _TypewriterTextState();
}

class _TypewriterTextState extends State<TypewriterText> with AutomaticKeepAliveClientMixin {
  /// Giữ tiến độ khi tin bị cuộn khỏi màn hình
  @override
  bool get wantKeepAlive => true;

  late final List<TextSpan> _spans = formatAnswer(widget.text);
  /// Số ký tự nhìn thấy, không tính ký hiệu Markdown
  late final int _length =
      _spans.fold(0, (sum, span) => sum + span.text!.characters.length);
  Timer? _timer;
  int _shown = 0;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(AppConfig.typewriterStep, (_) {
      setState(() => _shown += AppConfig.typewriterChars);
      if (_shown >= _length) _finish();
    });
  }

  void _finish() {
    _timer?.cancel();
    widget.onDone();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return GestureDetector(
      onTap: _finish,
      child: Text.rich(TextSpan(children: takeSpans(_spans, _shown))),
    );
  }
}
