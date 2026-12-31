import 'dart:async';
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers.dart';

const answer = 'Phạt tiền theo quy định.';
const disclaimer = 'Thông tin tham khảo, không thay thế tư vấn pháp lý';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('hỏi: hiện tiến trình, câu trả lời, trích dẫn và dòng tham khảo', (tester) async {
    final stream = StreamController<List<int>>();
    await pumpApp(tester, apiWith((_, _) async => http.StreamedResponse(stream.stream, 200)));
    expect(find.text(disclaimer), findsOneWidget);

    await ask(tester, 'Vượt đèn đỏ?');
    stream.add(utf8.encode(sse('progress', {'message': 'Đang tra cứu...'})));
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.text('Đang tra cứu...'), findsOneWidget);
    expect(tester.widget<IconButton>(find.byKey(const Key('chat-send'))).onPressed, isNull);
    expect(inputText(tester), 'Vượt đèn đỏ?');

    stream.add(utf8.encode(sse('done', done())));
    unawaited(stream.close());
    await settle(tester);

    expect(find.text(answer), findsOneWidget);
    expect(find.text(citation['fullReference']!), findsOneWidget);
    expect(inputText(tester), isEmpty);
  });

  testWidgets('câu trả lời hiện dần, chạm vào thì đủ ngay', (tester) async {
    final long = 'Người điều khiển xe 👨‍👩‍👧 bị phạt. ' * 20;
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done(answer: long)))));

    await ask(tester, 'q');
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.text(long), findsNothing);
    expect(find.textContaining('Người điều'), findsOneWidget);

    await tester.tap(find.byKey(const Key('typewriter')));
    await tester.pump();

    expect(find.text(long), findsOneWidget);
  });

  testWidgets('Markdown: chữ đậm, gạch đầu dòng, tiêu đề; không lộ ký hiệu khi đang chạy', (tester) async {
    const raw = '### Mức phạt\n* Phạt **4 đến 6 triệu** đồng.\n- Còn lẻ ** giữ nguyên.';
    const shown = 'Mức phạt\n• Phạt 4 đến 6 triệu đồng.\n• Còn lẻ ** giữ nguyên.';
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done(answer: raw)))));

    await ask(tester, 'q');
    // Đủ để chữ chạy tới giữa đoạn đậm
    for (var i = 0; i < 9; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    final partial = find.descendant(
        of: find.byKey(const Key('typewriter')), matching: find.byType(Text));
    expect(tester.widget<Text>(partial).textSpan!.toPlainText(), isNot(contains('*')));
    await settle(tester);

    expect(find.text(shown), findsOneWidget);
    final bold = <String>[];
    tester.widget<Text>(find.text(shown)).textSpan!.visitChildren((span) {
      if (span is TextSpan && span.style?.fontWeight == FontWeight.bold) bold.add(span.text!);
      return true;
    });
    expect(bold, ['Mức phạt', '4 đến 6 triệu']);
  });

  testWidgets('hỏi tiếp khi chữ đang chạy: câu trước chạy xong không bị chạy lại', (tester) async {
    final long = 'Người điều khiển xe bị phạt theo quy định. ' * 5;
    final second = StreamController<List<int>>();
    var calls = 0;
    await pumpApp(
        tester,
        apiWith((_, _) async => ++calls == 1
            ? ok(sse('done', done(answer: long)))
            : http.StreamedResponse(second.stream, 200)));

    await ask(tester, 'câu 1');
    await ask(tester, 'câu 2');
    await settle(tester);
    expect(find.byType(ActionChip), findsOneWidget);

    second.add(utf8.encode(sse('progress', {'message': 'Đang tra cứu...'})));
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.byType(ActionChip), findsOneWidget);
    unawaited(second.close());
    await settle(tester);
  });

  testWidgets('chip trích dẫn chỉ hiện khi chữ đã chạy xong', (tester) async {
    final long = 'Người điều khiển xe bị phạt theo quy định. ' * 20;
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done(answer: long)))));

    await ask(tester, 'q');
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byType(ActionChip), findsNothing);

    await tester.tap(find.byKey(const Key('typewriter')));
    await tester.pump();

    expect(find.text(citation['fullReference']!), findsOneWidget);
  });

  testWidgets('cuộn đi rồi cuộn lại, hiệu ứng không chạy lại từ đầu', (tester) async {
    final old = [for (var i = 0; i < 40; i++) {'fromUser': true, 'text': 'cũ $i'}];
    final long = 'Người điều khiển xe bị phạt theo quy định. ' * 40;
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done(answer: long)))),
        stored: {'chat_history': jsonEncode({'sessionId': 's', 'messages': old})});
    await ask(tester, 'q');
    for (var i = 0; i < 30; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    final typing = find.descendant(
        of: find.byKey(const Key('typewriter'), skipOffstage: false),
        matching: find.byType(Text, skipOffstage: false),
        skipOffstage: false);
    final before = tester.widget<Text>(typing).textSpan!.toPlainText().length;

    final position = tester.state<ScrollableState>(find.byType(Scrollable).first).position;
    position.jumpTo(position.maxScrollExtent);
    await tester.pump();
    position.jumpTo(0);
    await tester.pump();

    expect(before, greaterThan(0));
    expect(tester.widget<Text>(typing).textSpan!.toPlainText().length,
        greaterThanOrEqualTo(before));
  });

  testWidgets('bấm trích dẫn hiện nguyên văn', (tester) async {
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done()))));
    await ask(tester, 'q');
    await settle(tester);

    await tester.tap(find.text(citation['fullReference']!));
    await settle(tester);

    expect(find.text('NGUYÊN VĂN ĐIỀU 7'), findsOneWidget);
  });

  testWidgets('trích dẫn không có nguyên văn thì báo rõ', (tester) async {
    final noSource = {...done(), 'verifiedSources': <Object>[]};
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', noSource))));
    await ask(tester, 'q');
    await settle(tester);

    await tester.tap(find.text(citation['fullReference']!));
    await settle(tester);

    expect(find.text('Chưa có nguyên văn cho trích dẫn này.'), findsOneWidget);
  });

  testWidgets('câu hỏi thứ hai gửi lại sessionId', (tester) async {
    final sessions = <Object?>[];
    await pumpApp(tester, apiWith((_, body) async {
      sessions.add(jsonDecode(body)['sessionId']);
      return ok(sse('done', done()));
    }));

    await ask(tester, 'một');
    await settle(tester);
    await ask(tester, 'hai');
    await settle(tester);

    expect(sessions, ['', 's-1']);
  });

  testWidgets('thiếu căn cứ: báo rõ, không có trích dẫn', (tester) async {
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done(isGrounded: false)))));
    await ask(tester, 'q');
    await settle(tester);

    expect(find.text('Chưa đủ căn cứ pháp lý để trả lời chắc chắn.'), findsOneWidget);
    expect(find.byType(ActionChip), findsNothing);
  });

  final failures = <String, (Future<http.StreamedResponse> Function(), String)>{
    'mất mạng': (() async => throw http.ClientException('x'), 'Không kết nối được máy chủ.'),
    '429': (() async => http.StreamedResponse(const Stream.empty(), 429), 'Bạn gửi quá nhanh, chờ một chút.'),
    '500': (() async => http.StreamedResponse(const Stream.empty(), 500), 'Hệ thống đang gặp sự cố.'),
    'sự kiện error': (() async => ok(sse('error', {'message': 'm'})), 'Hệ thống đang gặp sự cố.'),
    'JSON hỏng': (() async => ok('event: done\ndata: {\n\n'), 'Hệ thống đang gặp sự cố.'),
    'luồng đứt trước done': (() async => ok(sse('progress', {'message': 'p'})), 'Không kết nối được máy chủ.'),
  };
  for (final entry in failures.entries) {
    testWidgets('lỗi ${entry.key}: thông báo, thử lại được, giữ câu đã gõ', (tester) async {
      var calls = 0;
      await pumpApp(tester, apiWith((_, _) async {
        calls++;
        return calls == 1 ? entry.value.$1() : ok(sse('done', done()));
      }));

      await ask(tester, 'câu của tôi');
      await settle(tester);

      expect(find.text(entry.value.$2), findsOneWidget);
      expect(inputText(tester), 'câu của tôi');

      await tester.tap(find.text('Thử lại'));
      await settle(tester);

      expect(find.text(answer), findsOneWidget);
      expect(inputText(tester), isEmpty);
    });
  }

  testWidgets('401/403 báo sai cấu hình, không có Thử lại', (tester) async {
    await pumpApp(tester, apiWith((_, _) async => http.StreamedResponse(const Stream.empty(), 403)));
    await ask(tester, 'q');
    await settle(tester);

    expect(find.text('Ứng dụng cấu hình sai khoá truy cập.'), findsOneWidget);
    expect(find.text('Thử lại'), findsNothing);
  });

  testWidgets('mở lại app thấy lịch sử, không chạy hiệu ứng', (tester) async {
    final api = apiWith((_, _) async => ok(sse('done', done())));
    await pumpApp(tester, api);
    await ask(tester, 'câu cũ');
    await settle(tester);

    await pumpApp(tester, api);
    await tester.pump();

    expect(find.text('câu cũ'), findsOneWidget);
    expect(find.text(answer), findsOneWidget);
  });

  testWidgets('lịch sử hỏng thì bắt đầu trống', (tester) async {
    await pumpApp(tester, apiWith((_, _) async => ok('')), stored: {'chat_history': '{hỏng'});

    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('chat-input')), findsOneWidget);
  });

  testWidgets('chỉ giữ 100 tin mới nhất', (tester) async {
    final old = [for (var i = 0; i < 100; i++) {'fromUser': true, 'text': 'cũ $i'}];
    await pumpApp(tester, apiWith((_, _) async => ok(sse('done', done()))),
        stored: {'chat_history': jsonEncode({'sessionId': 's', 'messages': old})});
    await ask(tester, 'mới');
    await settle(tester);

    final prefs = await SharedPreferences.getInstance();
    final saved = jsonDecode(prefs.getString('chat_history')!)['messages'] as List;
    expect(saved, hasLength(100));
    expect(saved.first['text'], 'cũ 2');
    expect(saved[98]['text'], 'mới');
  });

  testWidgets('xoá khi đang chờ: câu trả lời muộn không hiện, sessionId đặt lại', (tester) async {
    final slow = StreamController<List<int>>();
    final sessions = <Object?>[];
    await pumpApp(tester, apiWith((_, body) async {
      sessions.add(jsonDecode(body)['sessionId']);
      return sessions.length == 2 ? http.StreamedResponse(slow.stream, 200) : ok(sse('done', done()));
    }));
    await ask(tester, 'một');
    await settle(tester);
    await ask(tester, 'hai');

    await tester.tap(find.byKey(const Key('chat-clear')));
    await settle(tester);
    await tester.tap(find.text('Xoá'));
    await settle(tester);
    slow.add(utf8.encode(sse('done', done(answer: 'MUỘN'))));
    unawaited(slow.close());
    await settle(tester);

    expect(find.text('MUỘN'), findsNothing);
    expect(find.text(answer), findsNothing);
    await ask(tester, 'ba');
    await settle(tester);
    expect(sessions.last, '');
  });
}
