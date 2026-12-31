import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../config.dart';
import '../../data/models.dart';
import '../../logic/find_source.dart';
import 'answer_format.dart';
import 'chat_view_model.dart';
import 'source_sheet.dart';
import 'typewriter_text.dart';

const disclaimer = 'Thông tin tham khảo, không thay thế tư vấn pháp lý';

class ChatScreen extends ConsumerStatefulWidget {
  const ChatScreen({super.key});

  @override
  ConsumerState<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends ConsumerState<ChatScreen> {
  final _input = TextEditingController();

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final answered = await ref.read(chatProvider.notifier).send(_input.text);
    if (answered && mounted) _input.clear();
  }

  Future<void> _confirmClear() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Xoá lịch sử chat?'),
        content: const Text('Không khôi phục được.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Huỷ')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Xoá')),
        ],
      ),
    );
    if (confirmed == true) await ref.read(chatProvider.notifier).clear();
  }

  @override
  Widget build(BuildContext context) {
    final chat = ref.watch(chatProvider);
    final theme = Theme.of(context);
    final failure = chat.failure;

    // Danh sách đảo ngược: phần tử đầu nằm dưới cùng
    final items = <Widget>[
      if (chat.pendingQuery case final query?) ...[
        _Bubble(fromUser: true, child: Text(query)),
        Semantics(
          liveRegion: true,
          child: ListTile(
            leading: const SizedBox.square(
                dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
            title: Text(chat.progress ?? 'Đang gửi...'),
          ),
        ),
      ],
      if (failure != null)
        Card(
          color: theme.colorScheme.errorContainer,
          child: ListTile(
            title: Text(failure.userMessage),
            trailing: failure.canRetry
                ? TextButton(onPressed: _send, child: const Text('Thử lại'))
                : null,
          ),
        ),
    ].reversed.toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('CivicLaw'),
        actions: [
          IconButton(
            key: const Key('chat-clear'),
            tooltip: 'Xoá lịch sử',
            icon: const Icon(Icons.delete_outline),
            onPressed: _confirmClear,
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: ListView(
              reverse: true,
              padding: const EdgeInsets.all(12),
              children: [
                ...items,
                for (final message in chat.messages.reversed)
                  _Message(key: ObjectKey(message), message: message),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(disclaimer, style: theme.textTheme.bodySmall),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 4, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('chat-input'),
                    controller: _input,
                    readOnly: chat.busy,
                    minLines: 1,
                    maxLines: 4,
                    maxLength: AppConfig.maxQueryLength,
                    decoration: const InputDecoration(
                      hintText: 'Nhập câu hỏi...',
                      counterText: '',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                IconButton(
                  key: const Key('chat-send'),
                  tooltip: 'Gửi',
                  icon: const Icon(Icons.send),
                  onPressed: chat.busy ? null : _send,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.fromUser, required this.child});

  final bool fromUser;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Align(
      alignment: fromUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Card(
        color: fromUser ? colors.primaryContainer : colors.surfaceContainerHigh,
        child: Padding(padding: const EdgeInsets.all(12), child: child),
      ),
    );
  }
}

class _Message extends ConsumerWidget {
  const _Message({super.key, required this.message});

  final ChatMessage message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return _Bubble(
      fromUser: message.fromUser,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!message.isGrounded)
            const Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: Text('Chưa đủ căn cứ pháp lý để trả lời chắc chắn.',
                  style: TextStyle(fontWeight: FontWeight.bold)),
            ),
          if (message.animate)
            TypewriterText(
              key: const Key('typewriter'),
              text: message.text,
              onDone: () => ref.read(chatProvider.notifier).markShown(message),
            )
          else if (message.fromUser)
            Text(message.text)
          else
            Text.rich(TextSpan(children: formatAnswer(message.text))),
          // Chip chỉ hiện sau khi chữ chạy xong, để trích dẫn không đi trước câu trả lời
          Wrap(
            spacing: 8,
            children: [
              for (final citation in message.animate ? const <Citation>[] : message.citations)
                ActionChip(
                  label: Text(citation.fullReference),
                  onPressed: () => showSourceSheet(
                      context, citation, findSources(citation, message.sources)),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
