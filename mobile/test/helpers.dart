import 'dart:async';
import 'dart:convert';

import 'package:civiclaw_app/data/chat_history_store.dart';
import 'package:civiclaw_app/data/gateway_api.dart';
import 'package:civiclaw_app/features/chat/chat_view_model.dart';
import 'package:civiclaw_app/main.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const citation = {
  'fullReference': 'Điều 7 Nghị định 168/2024/NĐ-CP',
  'article': 'Điều 7',
  'docNumber': '168/2024/NĐ-CP',
};
const source = {
  'id': 'c1',
  'fullReference': 'Khoản 1 Điều 7 Nghị định 168/2024/NĐ-CP',
  'docNumber': '168/2024/NĐ-CP',
  'content': 'NGUYÊN VĂN ĐIỀU 7',
};

String sse(String event, Object data) => 'event: $event\ndata: ${jsonEncode(data)}\n\n';

Map<String, Object> done({String answer = 'Phạt tiền theo quy định.', bool isGrounded = true}) => {
      'sessionId': 's-1',
      'answer': answer,
      'isGrounded': isGrounded,
      'citations': isGrounded ? [citation] : [],
      'verifiedSources': isGrounded ? [source] : [],
    };

http.StreamedResponse ok(String body) =>
    http.StreamedResponse(Stream.value(utf8.encode(body)), 200);

GatewayApi apiWith(Future<http.StreamedResponse> Function(http.BaseRequest, String) handler) =>
    GatewayApi(
      client: MockClient.streaming((request, bytes) async => handler(request, await bytes.bytesToString())),
      baseUrl: 'http://gateway',
      appKey: 'app-key',
    );

Future<void> pumpApp(WidgetTester tester, GatewayApi api, {Map<String, Object>? stored}) async {
  if (stored != null) SharedPreferences.setMockInitialValues(stored);
  final prefs = await SharedPreferences.getInstance();
  await tester.pumpWidget(ProviderScope(
    key: UniqueKey(),
    overrides: [
      gatewayApiProvider.overrideWithValue(api),
      historyStoreProvider.overrideWithValue(ChatHistoryStore(prefs)),
    ],
    child: const CivicLawApp(),
  ));
}

Future<void> ask(WidgetTester tester, String question) async {
  await tester.enterText(find.byKey(const Key('chat-input')), question);
  await tester.pump();
  await tester.tap(find.byKey(const Key('chat-send')));
  await tester.pump(const Duration(milliseconds: 50));
}

/// Đợi hiệu ứng gõ chữ chạy xong
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 20; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

String inputText(WidgetTester tester) =>
    tester.widget<TextField>(find.byKey(const Key('chat-input'))).controller!.text;
