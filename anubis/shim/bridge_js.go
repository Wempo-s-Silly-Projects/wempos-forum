// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

//go:build js && wasm

// The one file the forum adds to upstream Anubis's main package (through
// `go build -overlay`; no upstream file is edited). Anubis itself runs
// unmodified and listens on its usual address, which under GOOS=js is Go's
// in-process network. Nothing outside the program can dial that, so this
// exposes one JavaScript function that makes an ordinary HTTP request to it
// from the inside and hands back the answer.
//
//	__anubisFetch(method, url, [[name, value], ...], body) -> Promise<{status, headers, body}>
package main

import (
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"syscall/js"
)

func init() {
	client := &http.Client{
		Transport: &http.Transport{
			// A set DialContext also keeps Go from using fetch() here.
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				var dialer net.Dialer
				return dialer.DialContext(ctx, *bindNetwork, "127.0.0.1"+*bind)
			},
			DisableCompression: true,
		},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	uint8Array := js.Global().Get("Uint8Array")

	roundTrip := func(args []js.Value) (js.Value, error) {
		var body io.Reader
		if len(args) > 3 && args[3].InstanceOf(uint8Array) {
			buf := make([]byte, args[3].Get("byteLength").Int())
			js.CopyBytesToGo(buf, args[3])
			body = bytes.NewReader(buf)
		}
		req, err := http.NewRequest(args[0].String(), args[1].String(), body)
		if err != nil {
			return js.Value{}, err
		}
		// Anubis listens in plain HTTP; the visitor's scheme travels in
		// X-Forwarded-Proto, as it does behind any reverse proxy.
		req.URL.Scheme = "http"
		for i := 0; i < args[2].Length(); i++ {
			pair := args[2].Index(i)
			if name := pair.Index(0).String(); http.CanonicalHeaderKey(name) == "Host" {
				req.Host = pair.Index(1).String()
			} else {
				req.Header.Add(name, pair.Index(1).String())
			}
		}
		// No User-Agent of Go's own: Anubis must see exactly what was sent.
		if _, sent := req.Header["User-Agent"]; !sent {
			req.Header.Set("User-Agent", "")
		}
		res, err := client.Do(req)
		if err != nil {
			return js.Value{}, err
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil {
			return js.Value{}, err
		}
		headers := js.Global().Get("Array").New()
		for name, values := range res.Header {
			for _, value := range values {
				headers.Call("push", js.ValueOf([]any{name, value}))
			}
		}
		out := uint8Array.New(len(data))
		js.CopyBytesToJS(out, data)
		return js.ValueOf(map[string]any{"status": res.StatusCode, "headers": headers, "body": out}), nil
	}

	js.Global().Set("__anubisFetch", js.FuncOf(func(_ js.Value, args []js.Value) any {
		return js.Global().Get("Promise").New(js.FuncOf(func(_ js.Value, settle []js.Value) any {
			go func() {
				result, err := roundTrip(args)
				if err != nil {
					settle[1].Invoke(js.Global().Get("Error").New(err.Error()))
					return
				}
				settle[0].Invoke(result)
			}()
			return nil
		}))
	}))
}
