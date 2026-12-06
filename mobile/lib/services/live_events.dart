import 'dart:async' show StreamController;
import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'services/api.dart';

/// Live events (new bid, request matched, request cancelled) over WebSocket.
class LiveEvents {
  static WebSocketChannel? _channel;
  static final StreamController<Map<String, dynamic>> _stream =
      StreamController.broadcast();

  static Stream<Map<String, dynamic>> get stream => _stream.stream;

  static Future<void> connect() async {
    if (Api.token == null) return;
    final wsUrl = Api.baseUrl.replaceFirst(RegExp(r'^http'), 'ws') + '/ws?token=${Api.token}';
    _channel = WebSocketChannel.connect(Uri.parse(wsUrl));
    await _channel!.ready;
    _channel!.stream.listen((m) {
      try { _stream.add(jsonDecode(m)); } catch (_) {}
    });
  }

  static void disconnect() { _channel?.sink.close(); _channel = null; }
}
