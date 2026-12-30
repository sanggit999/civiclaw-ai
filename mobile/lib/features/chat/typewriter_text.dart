import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../config.dart';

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

  Timer? _timer;
  int _shown = 0;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(AppConfig.typewriterStep, (_) {
      setState(() => _shown += AppConfig.typewriterChars);
      if (_shown >= widget.text.characters.length) _finish();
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
    // Cắt theo ký tự hiển thị để không xẻ đôi emoji
    return GestureDetector(
      onTap: _finish,
      child: Text(widget.text.characters.take(_shown).toString()),
    );
  }
}
