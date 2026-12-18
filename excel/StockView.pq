let
    Endpoint = "https://stock-view-blue.vercel.app/api/excel",
    ReadPage = (cursor as text) as record =>
        Json.Document(Web.Contents(Endpoint, [
            Query = [cursor = cursor],
            Timeout = #duration(0, 0, 1, 30),
            IsRetry = true
        ])),
    Pages = List.Generate(
        () => ReadPage("start"),
        each _ <> null,
        each if [next] = null then null else ReadPage([next]),
        each [rows]
    ),
    Records = List.Buffer(List.Combine(Pages)),
    Prices = if List.IsEmpty(Records) or List.Count(Records) > 5000
        then error "Check the StockView price feed. Previous prices may be visible."
        else Table.FromRecords(Records, type table [isin = text, price = number, asOf = text]),
    Typed = Table.TransformColumns(Prices, {
        {"asOf", each DateTime.FromText(_, [Format = "yyyy-MM-dd'T'HH:mm:ss", Culture = "en-US"]), type datetime}
    })
in
    Typed
