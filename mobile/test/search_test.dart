import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers.dart';

http.StreamedResponse jsonOk(Object data) => ok(jsonEncode({'success': true, 'data': data}));

final domains = {
  'domains': [
    {'code': 'LABOR', 'name': 'Lao động'},
  ],
};
const hit = {
  'chunk': {
    'id': 'c25',
    'fullReference': 'Điều 25 Bộ luật Lao động 2019',
    'docNumber': '45/2019/QH14',
    'content': 'Thời gian thử việc do hai bên thỏa thuận.',
  },
  'score': 0.9,
};

Future<void> openSearch(WidgetTester tester) async {
  await tester.tap(find.text('Tra cứu'));
  await settle(tester);
}

Future<void> search(WidgetTester tester, String query) async {
  await tester.enterText(find.byKey(const Key('search-input')), query);
  await tester.testTextInput.receiveAction(TextInputAction.search);
  await settle(tester);
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('gửi query và domain, không gửi mode; hiện danh sách', (tester) async {
    final bodies = <Object?>[];
    await pumpApp(tester, apiWith((request, body) async {
      if (request.url.path.endsWith('/domains')) return jsonOk(domains);
      bodies.add(jsonDecode(body));
      return jsonOk({'isFound': true, 'results': [hit]});
    }));
    await openSearch(tester);

    await search(tester, 'thử việc');
    await tester.tap(find.text('Lao động'));
    await settle(tester);

    expect(bodies, [
      {'query': 'thử việc'},
      {'query': 'thử việc', 'domain': 'LABOR'},
    ]);
    expect(find.text('Điều 25 Bộ luật Lao động 2019'), findsOneWidget);
  });

  testWidgets('isFound sai thì báo không tìm thấy', (tester) async {
    await pumpApp(tester, apiWith((request, _) async => request.url.path.endsWith('/domains')
        ? jsonOk(domains)
        : jsonOk({'isFound': false, 'results': [hit]})));
    await openSearch(tester);

    await search(tester, 'thử việc');

    expect(find.text('Không tìm thấy điều luật phù hợp.'), findsOneWidget);
    expect(find.text('Điều 25 Bộ luật Lao động 2019'), findsNothing);
  });

  testWidgets('không tải được lĩnh vực vẫn tìm được; lỗi tìm có Thử lại', (tester) async {
    var searches = 0;
    await pumpApp(tester, apiWith((request, _) async {
      if (request.url.path.endsWith('/domains')) throw http.ClientException('x');
      searches++;
      return searches == 1
          ? http.StreamedResponse(const Stream.empty(), 429)
          : jsonOk({'isFound': true, 'results': [hit]});
    }));
    await openSearch(tester);

    await search(tester, 'thử việc');
    expect(find.text('Bạn gửi quá nhanh, chờ một chút.'), findsOneWidget);

    await tester.tap(find.text('Thử lại'));
    await settle(tester);
    expect(find.text('Điều 25 Bộ luật Lao động 2019'), findsOneWidget);
  });

  testWidgets('đổi tab không mất đoạn chat', (tester) async {
    await pumpApp(tester, apiWith((request, _) async =>
        request.url.path.endsWith('/domains') ? jsonOk(domains) : ok(sse('done', done()))));
    await ask(tester, 'câu trên tab hỏi đáp');
    await settle(tester);

    await openSearch(tester);
    await tester.tap(find.text('Hỏi đáp'));
    await settle(tester);

    expect(find.text('câu trên tab hỏi đáp'), findsOneWidget);
  });
}
