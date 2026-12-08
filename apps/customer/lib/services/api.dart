import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Central API client for the CUSTOMER app. Talks to the Addis Go backend.
class Api {
  static String baseUrl = 'http://10.0.2.2:3000'; // Android emulator → host machine

  static String? _token;
  static String? get token => _token;

  static Future<void> init() async {
    final sp = await SharedPreferences.getInstance();
    _token = sp.getString('token');
  }

  static Future<void> saveToken(String? t) async {
    _token = t;
    final sp = await SharedPreferences.getInstance();
    if (t == null) await sp.remove('token'); else await sp.setString('token', t);
  }

  static Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    if (_token != null) 'Authorization': 'Bearer $_token',
  };

  static Uri u(String path) => Uri.parse('$baseUrl/api$path');

  static Future<Map<String, dynamic>> get(String path) async {
    final r = await http.get(u(path), headers: _headers);
    return _handle(r);
  }

  static Future<Map<String, dynamic>> post(String path, [Map<String, dynamic>? body]) async {
    final r = await http.post(u(path), headers: _headers, body: jsonEncode(body ?? {}));
    return _handle(r);
  }

  static Map<String, dynamic> _handle(http.Response r) {
    final data = jsonDecode(r.body.isEmpty ? '{}' : r.body);
    if (r.statusCode >= 400) {
      throw ApiException(data['error'] ?? 'error ${r.statusCode}', r.statusCode);
    }
    return data as Map<String, dynamic>;
  }
}

class ApiException implements Exception {
  final String message;
  final int status;
  ApiException(this.message, this.status);
  @override
  String toString() => message;
}

/// A place chosen on the map or from search — anything the customer can pick.
class Place {
  final String name;
  final String address;
  final double lat;
  final double lng;
  Place({required this.name, this.address = '', required this.lat, required this.lng});
  Map<String, dynamic> toJson() => {'name': name, 'lat': lat, 'lng': lng};
}
