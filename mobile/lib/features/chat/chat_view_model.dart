import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../../config.dart';
import '../../data/chat_history_store.dart';
import '../../data/gateway_api.dart';
import '../../data/models.dart';

final gatewayApiProvider = Provider<GatewayApi>((ref) {
  final client = http.Client();
  ref.onDispose(client.close);
  return GatewayApi(client: client, baseUrl: AppConfig.gatewayUrl, appKey: AppConfig.appKey);
});

/// main() gán bằng kho đã mở SharedPreferences
final historyStoreProvider = Provider<ChatHistoryStore>((ref) => throw UnimplementedError());

final chatProvider = NotifierProvider<ChatViewModel, ChatState>(ChatViewModel.new);

class ChatState {
  const ChatState({
    this.messages = const [],
    this.sessionId = '',
    this.pendingQuery,
    this.progress,
    this.failure,
  });

  final List<ChatMessage> messages;
  final String sessionId;
  /// Khác null nghĩa là đang chờ trả lời
  final String? pendingQuery;
  final String? progress;
  final ApiFailure? failure;

  bool get busy => pendingQuery != null;
}

class ChatViewModel extends Notifier<ChatState> {
  /// Tăng mỗi lần gửi hoặc xoá; câu trả lời của lượt cũ bị bỏ
  int _turn = 0;

  @override
  ChatState build() {
    final history = ref.read(historyStoreProvider).load();
    return ChatState(messages: history.messages, sessionId: history.sessionId);
  }

  /// Trả true khi đã có câu trả lời, để màn hình xoá ô nhập
  Future<bool> send(String text) async {
    final query = text.trim();
    if (query.isEmpty || state.busy) return false;

    final turn = ++_turn;
    final sessionId = state.sessionId;
    // Luôn lấy state.messages hiện tại: markShown có thể đổi danh sách trong lúc chờ
    state = ChatState(messages: state.messages, sessionId: sessionId, pendingQuery: query);

    try {
      final events = ref.read(gatewayApiProvider).chatStream(query: query, sessionId: sessionId);
      await for (final event in events) {
        if (turn != _turn) return false;
        switch (event) {
          case ChatProgress():
            state = ChatState(
                messages: state.messages,
                sessionId: sessionId,
                pendingQuery: query,
                progress: event.message);
          case ChatDone():
            final messages = [
              ...state.messages,
              ChatMessage(fromUser: true, text: query),
              ChatMessage(
                  fromUser: false,
                  text: event.answer,
                  isGrounded: event.isGrounded,
                  citations: event.isGrounded ? event.citations : const [],
                  sources: event.isGrounded ? event.sources : const [],
                  animate: true),
            ];
            state = ChatState(messages: messages, sessionId: event.sessionId);
            await ref.read(historyStoreProvider).save(event.sessionId, messages);
            return true;
        }
      }
    } on ApiFailure catch (failure) {
      if (turn == _turn) {
        state = ChatState(messages: state.messages, sessionId: sessionId, failure: failure);
      }
    }
    return false;
  }

  /// Đánh dấu đã chạy xong hiệu ứng để cuộn lại không chạy lần nữa
  void markShown(ChatMessage message) {
    state = ChatState(
      messages: [for (final item in state.messages) identical(item, message) ? item.shown() : item],
      sessionId: state.sessionId,
      pendingQuery: state.pendingQuery,
      progress: state.progress,
      failure: state.failure,
    );
  }

  Future<void> clear() async {
    _turn++;
    state = const ChatState();
    await ref.read(historyStoreProvider).clear();
  }
}
