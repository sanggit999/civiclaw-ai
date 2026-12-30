import 'package:material_ui/material_ui.dart';

import 'chat/chat_screen.dart';
import 'search/search_screen.dart';

/// Hai tab; màn tra cứu chỉ dựng khi mở lần đầu, sau đó giữ nguyên trạng thái
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  bool _searchOpened = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(
        index: _tab,
        children: [
          const ChatScreen(),
          if (_searchOpened) const SearchScreen() else const SizedBox.shrink(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (index) => setState(() {
          _tab = index;
          if (index == 1) _searchOpened = true;
        }),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.forum_outlined), label: 'Hỏi đáp'),
          NavigationDestination(icon: Icon(Icons.search), label: 'Tra cứu'),
        ],
      ),
    );
  }
}
