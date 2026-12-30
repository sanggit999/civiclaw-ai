import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../config.dart';
import 'models.dart';

typedef ChatHistory = ({String sessionId, List<ChatMessage> messages});

/// Lịch sử chat chỉ nằm trên máy
class ChatHistoryStore {
  ChatHistoryStore(this._prefs);

  static const _key = 'chat_history';
  final SharedPreferences _prefs;

  ChatHistory load() {
    const empty = (sessionId: '', messages: <ChatMessage>[]);
    try {
      final raw = _prefs.getString(_key);
      if (raw == null) return empty;
      final json = jsonDecode(raw) as Json;
      return (
        sessionId: json['sessionId'] as String? ?? '',
        messages: [for (final item in json['messages'] as List) ChatMessage.fromJson(item as Json)],
      );
    } catch (error) {
      debugPrint('Bỏ lịch sử chat bị hỏng: $error');
      return empty;
    }
  }

  Future<void> save(String sessionId, List<ChatMessage> messages) async {
    final start = messages.length - AppConfig.maxStoredMessages;
    final kept = start > 0 ? messages.sublist(start) : messages;
    try {
      await _prefs.setString(
          _key,
          jsonEncode({
            'sessionId': sessionId,
            'messages': [for (final message in kept) message.toJson()],
          }));
    } catch (error) {
      debugPrint('Không lưu được lịch sử chat: $error');
    }
  }

  Future<void> clear() => _prefs.remove(_key);
}
