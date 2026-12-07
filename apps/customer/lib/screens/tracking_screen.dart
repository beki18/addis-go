import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../services/api.dart';
import '../services/live_events.dart';

/// Live tracking: the driver's car moves on the map in real time while
/// WebSocket position updates arrive; PIN shown; rate at the end.
class TrackingScreen extends StatefulWidget {
  const TrackingScreen({super.key, this.accepted});
  final Map<String, dynamic>? accepted;
  @override
  State<TrackingScreen> createState() => _TrackingScreenState();
}

class _TrackingScreenState extends State<TrackingScreen> {
  Map<String, dynamic>? _trip;
  LatLng? _driverPos;
  int _rating = 0;
  bool _sending = false;
  StreamSubscription? _sub;
  final MapController _map = MapController();

  @override
  void initState() {
    super.initState();
    final a = widget.accepted;
    if (a != null) {
      final d = a['driver'] ?? {};
      if (d['lat'] != null) _driverPos = LatLng((d['lat'] as num).toDouble(), (d['lng'] as num).toDouble());
    }
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'driver:location') {
        setState(() => _driverPos = LatLng((e['lat'] as num).toDouble(), (e['lng'] as num).toDouble()));
      } else if (e['type'] == 'trip:completed') {
        _loadTrip();
      }
    });
    _loadTrip();
  }

  Future<void> _loadTrip() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      setState(() => _trip = r['trip']);
      final d = r['trip']?['driver'];
      if (d != null && d['lat'] != null) {
        setState(() => _driverPos = LatLng((d['lat'] as num).toDouble(), (d['lng'] as num).toDouble()));
        _map.move(_driverPos!, 14);
      }
    } on ApiException catch (_) {}
  }

  Future<void> _rate(int stars) async {
    setState(() { _rating = stars; _sending = true; });
    try {
      final t = _trip;
      if (t != null) {
        await Api.post('/trips/rate', {'tripId': t['id'], 'stars': stars, 'by': 'customer'});
      }
    } catch (_) {}
    if (mounted) setState(() => _sending = false);
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final t = _trip;
    final done = t == null ? false : t['status'] == 'completed';
    final a = widget.accepted;
    final from = (t?['from'] ?? a?['from']) as Map?;
    final to = (t?['to'] ?? a?['to']) as Map?;
    return Scaffold(
      appBar: AppBar(title: const Text('Your ride')),
      body: Column(children: [
        Expanded(child: FlutterMap(
          mapController: _map,
          options: MapOptions(initialCenter: _driverPos ?? const LatLng(9.03, 38.74), initialZoom: 13),
          children: [
            TileLayer(
              urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
              userAgentPackageName: 'et.addisgo.customer',
            ),
            MarkerLayer(markers: [
              if (from != null) Marker(
                point: LatLng((from['lat'] as num).toDouble(), (from['lng'] as num).toDouble()),
                width: 40, height: 40,
                child: const CircleAvatar(backgroundColor: Colors.green, child: Text('A', style: TextStyle(color: Colors.white))),
              ),
              if (to != null) Marker(
                point: LatLng((to['lat'] as num).toDouble(), (to['lng'] as num).toDouble()),
                width: 40, height: 40,
                child: const CircleAvatar(backgroundColor: Colors.red, child: Text('B', style: TextStyle(color: Colors.white))),
              ),
              if (_driverPos != null) Marker(
                point: _driverPos!,
                width: 44, height: 44,
                child: const Icon(Icons.directions_car, color: Color(0xFF00A884), size: 36),
              ),
            ]),
          ],
        )),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
          child: SafeArea(top: false, child: done || t == null ? _donePanel() : _activePanel(a, t)),
        ),
      ]),
    );
  }

  Widget _activePanel(Map<String, dynamic>? a, Map<String, dynamic> t) {
    final driver = t['driver'] ?? a?['driver'] ?? {};
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Text('${t['fare'] ?? a?['fare']} ETB', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
        const Spacer(),
        Text('${driver['name'] ?? ''} · ★${driver['rating'] ?? ''}', style: const TextStyle(color: Colors.grey)),
      ]),
      Text('${driver['car'] ?? ''} · ${driver['color'] ?? ''} · plate ${driver['plate'] ?? ''}',
          style: const TextStyle(color: Colors.grey)),
      const SizedBox(height: 8),
      Card(color: Colors.orange.shade50, child: Padding(padding: const EdgeInsets.all(10),
        child: Column(children: [
          const Text('PIN for the driver'),
          Text('${t['pin'] ?? a?['pin'] ?? ''}', style: const TextStyle(fontSize: 30, fontWeight: FontWeight.bold, letterSpacing: 8)),
        ])),
    ]);
  }

  Widget _donePanel() => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Text('Ride completed 🎉', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
    const SizedBox(height: 6),
    const Text('Rate your driver:'),
    Row(mainAxisAlignment: MainAxisAlignment.center, children: [1, 2, 3, 4, 5].map((i) => IconButton(
      icon: Icon(Icons.star, color: i <= _rating ? Colors.amber : Colors.grey),
      onPressed: _sending ? null : () => _rate(i),
    )).toList()),
  ]);
}
