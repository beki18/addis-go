import 'dart:async';
import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import '../services/api.dart';

/// Free-text place search: types "noah green park" → live results from the
/// backend (OpenStreetMap + known local places). Tap map to pick a pin.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, required this.title, required this.near});
  final String title;
  final LatLng near;
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _controller = TextEditingController();
  List<dynamic> _results = [];
  bool _loading = false;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _search(''); // popular places on open
  }

  void _onChanged(String q) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () => _search(q));
  }

  Future<void> _search(String q) async {
    setState(() => _loading = true);
    try {
      final r = await Api.get('/places/search?q=${Uri.encodeComponent(q)}'
          '&lat=${widget.near.latitude}&lng=${widget.near.longitude}');
      if (mounted) setState(() => _results = r['places']);
    } on ApiException catch (_) {
      if (mounted) setState(() => _results = []);
    } finally { if (mounted) setState(() => _loading = false); }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Column(children: [
        Padding(padding: const EdgeInsets.all(12),
          child: TextField(
            controller: _controller,
            autofocus: true,
            onChanged: _onChanged,
            decoration: InputDecoration(
              hintText: 'e.g. Noah Green Park, Skylight Hotel…',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _loading ? const Padding(padding: EdgeInsets.all(10), child: CircularProgressIndicator(strokeWidth: 2)) : null,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
            ),
          )),
        Expanded(child: ListView.builder(
          itemCount: _results.length,
          itemBuilder: (_, i) {
            final p = _results[i];
            return ListTile(
              leading: const Icon(Icons.place_outlined),
              title: Text('${p['name']}'),
              subtitle: Text('${p['address'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis),
              onTap: () => Navigator.pop(context, Place(
                name: p['name'], address: p['address'] ?? '',
                lat: (p['lat'] as num).toDouble(), lng: (p['lng'] as num).toDouble(),
              )),
            );
          },
        )),
      ]),
    );
  }
}
