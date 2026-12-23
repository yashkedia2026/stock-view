let
    Endpoint = "https://stock-view-blue.vercel.app/api/excel",
    Schema = type table [isin = text, price = number, asOf = datetime, changePercent = Percentage.Type],
    ReadPage = (cursor as text) as record =>
        Json.Document(Web.Contents(Endpoint, [
            Query = [cursor = cursor],
            Timeout = #duration(0, 0, 1, 30)
        ])),
    Load = (limit as number) as table =>
        let
            Pages = List.Generate(
                () => ReadPage("start"),
                each _ <> null,
                each if [next] = null then null else ReadPage([next]),
                each [rows]
            ),
            Records = List.Buffer(List.FirstN(List.Combine(Pages), limit)),
            Prices = if List.IsEmpty(Records) or List.Count(Records) > 5000
                then error "Check the StockView price feed. Previous prices may be visible."
                else Table.FromRecords(Records, type table [isin = text, price = number, asOf = text, changePercent = nullable number]),
            Typed = Table.TransformColumns(Prices, {
                {"asOf", each DateTime.FromText(_, [Format = "yyyy-MM-dd'T'HH:mm:ss", Culture = "en-US"]), type datetime}
            }),
            Percent = Table.TransformColumns(Typed, {
                {"changePercent", each _, Percentage.Type}
            })
        in
            Percent,
    AllRows = Load(5001)
in
    Table.View(null, [
        GetType = () => Schema,
        GetRows = () => AllRows,
        OnTake = (n as number) => if n = 0 then #table(Schema, {}) else Load(n)
    ])
