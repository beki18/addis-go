import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api.dart';

/// Won ride: navigation map (route + driver position), route options with
/// congestion + recommended one, PIN, complete button.
class RideScreen extends StatefulWidget {
  const RideScreen({super.key});
  @override
  State<RideScreen> createState() => _RideScreenState();
}

class _RideScreenState extends State<RideScreen> {
  Map<String, dynamic>? _trip;
  bool _busy = false;
  Timer? _timer;
  int _selRoute = 0;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 8), (_) => _pushPosition());
  }

  Future<void> _load() async {
    try {
      final r = await Api.get('/driver/won-ride');
      if (!mounted) return;
      setState(() {
        _trip = r['trip'];
        final routes = (r['trip']?['routes'] ?? []) as List;
        final rec = routes.indexWhere((o) => o['recommended'] == 1);
        _selRoute = rec >= 0 ? rec : 0;
      });
    } on ApiException catch (_) {}
  }

  Future<void> _pushPosition() async {
    try {
      final pos = await Geolocator.getCurrentPosition();
      await Api.post('/driver/location', {'lat': pos.latitude, 'lng': pos.longitude});
    } catch (_) {}
  }

  Future<void> _complete() async {
    setState(() => _busy = true);
    try {
      await Api.post('/driver/complete-trip');
      if (!mounted) return;
      Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  void dispose() { _timer?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final t = _trip;
    if (t == null) return const Scaffold(body: Center(child: CircularProgressIndicator()));

    final routes = (t['routes'] ?? []) as List;
    final from = t['from'] as Map;
    final to = t['to'] as Map;
    final fromLL = LatLng((from['lat'] as num).toDouble(), (from['lng'] as num).toDouble());
    final toLL = LatLng((to['lat'] as num).toDouble(), (to['lng'] as num).toDouble());
    final sel = routes.isEmpty ? null : routes[_selRoute] as Map;

    return Scaffold(
      appBar: AppBar(title: const Text('Ride assigned')),
      body: Column(children: [
        /* navigation map with the chosen route */
        Expanded(child: FlutterMap(
          options: MapOptions(initialCenter: fromLL, initialZoom: 13.5),
          children: [
            TileLayer(
              urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
              userAgentPackageName: 'et.addisgo.driver',
            ),
            if (sel != null) PolylineLayer(polylines: [
              Polyline(
                points: (sel['polyline'] as List).map((p) =>
                    LatLng((p as List)[0] as double, p[1] as double)).toList(),
                color: const Color(0xFF00A884), strokeWidth: 6,
              ),
            ]),
            MarkerLayer(markers: [
              Marker(point: fromLL, width: 40, height: 40,
                  child: const CircleAvatar(backgroundColor: Colors.green, child: Text('A', style: TextStyle(color: Colors.white)))),
              Marker(point: toLL, width: 40, height: 40,
                  child: const CircleAvatar(backgroundColor: Colors.red, child: Text('B', style: TextStyle(color: Colors.white)))),
            ]),
          ],
        )),
        /* bottom panel: route options + PIN + complete */
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
          child: SafeArea(top: false, child: Column(mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${t['fare']} ETB won 🎉 · ${t['customer']} · ${t['payment_method']}',
                style: const TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            /* route options: pick considering traffic — recommended flagged */
            ...routes.asMap().entries.map((e) {
              final o = e.value as Map;
              final i = e.key;
              final cong = (o['congestion'] as num?);
              return ListTile(
                dense: true,
                selected: i == _selRoute,
                onTap: () => setState(() => _selRoute = i),
                title: Text('${o['label']} · ${o['km']} km · ${o['minutes']} min'
                    '${o['recommended'] == 1 ? '  ⭐ recommended' : ''}'),
                subtitle: cong != null && cong > 0.3
                    ? Text('congested — consider another route', style: TextStyle(color: Colors.orange.shade800, fontSize: 12))
                    : null,
                leading: Icon(Icons.route,
                    color: o['recommended'] == 1 ? Colors.green : Colors.grey),
              );
            }),
            Card(color: Colors.orange.shade50, child: Padding(padding: const EdgeInsets.all(10),
              child: Text('PIN: ${t['pin']}', style: const TextStyle(fontSize: 28,
                  fontWeight: FontWeight.bold, letterSpacing: 8)))),
            const SizedBox(height: 10),
            FilledButton(onPressed: _busy ? null : _complete,
                child: _busy ? const LinearProgressIndicator()
                    : const Text('Complete ride · back online')),
          ])),
        ),
      ]),
    );
  }
}
