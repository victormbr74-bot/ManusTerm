Option Explicit

Function MTEncode(value)
    Dim i, part, parts
    value = CStr(value)
    If Len(value) = 0 Then
        MTEncode = ""
        Exit Function
    End If
    ReDim parts(Len(value) - 1)
    For i = 1 To Len(value)
        part = AscW(Mid(value, i, 1)) And &HFFFF&
        parts(i - 1) = Right("0000" & Hex(part), 4)
    Next
    MTEncode = Join(parts, "")
End Function

Function MTDecode(value)
    Dim i, parts
    If Len(value) Mod 4 <> 0 Then Err.Raise 5, "ManusTerm", "Invalid terminal response"
    If Len(value) = 0 Then
        MTDecode = ""
        Exit Function
    End If
    ReDim parts(Len(value) \ 4 - 1)
    For i = 1 To Len(value) Step 4
        parts((i - 1) \ 4) = ChrW(CLng("&H" & Mid(value, i, 4)))
    Next
    MTDecode = Join(parts, "")
End Function

Function MTRpc(verb, value)
    WScript.StdOut.WriteLine "MT" & vbTab & verb & vbTab & MTEncode(value)
    MTRpc = MTDecode(WScript.StdIn.ReadLine)
End Function

Class MTSession
    Public LogFileName
    Private logFile

    Private Sub Class_Initialize()
        Set logFile = Nothing
    End Sub

    Public Sub Log(enabled)
        If Not logFile Is Nothing Then
            logFile.Close
            Set logFile = Nothing
        End If
        If enabled Then
            Dim fso
            Set fso = CreateObject("Scripting.FileSystemObject")
            Set logFile = fso.OpenTextFile(LogFileName, 8, True)
        End If
    End Sub

    Public Sub Record(value)
        If Not logFile Is Nothing Then logFile.Write value
    End Sub

    Public Sub SetStatusText(value)
        Call MTRpc("status", value)
    End Sub

    Public Property Get Connected()
        Connected = True
    End Property
End Class

Class MTScreen
    Public Synchronous, IgnoreEscape, MatchIndex
    Public Session

    Public Sub Send(value)
        Call MTRpc("send", value)
    End Sub

    Public Function ReadString(arguments)
        ReadString = ReadWithTimeout(arguments)
    End Function

    Public Function WaitForString(arguments)
        Dim discarded
        discarded = ReadWithTimeout(arguments)
        WaitForString = (MatchIndex > 0)
    End Function

    Public Function WaitForStrings(arguments)
        Dim discarded
        discarded = ReadWithTimeout(arguments)
        WaitForStrings = MatchIndex
    End Function

    Private Function ReadWithTimeout(arguments)
        Dim choices, last, timeout, i, fields, response, pos, value
        last = UBound(arguments)
        timeout = 0
        If last > 0 Then
            If VarType(arguments(last)) <> vbString And IsNumeric(arguments(last)) Then
                timeout = arguments(last)
                last = last - 1
            End If
        End If
        If IsArray(arguments(0)) Then
            choices = arguments(0)
            last = UBound(choices)
        Else
            choices = arguments
        End If
        fields = Replace(CStr(timeout), ",", ".")
        For i = LBound(choices) To last
            fields = fields & vbTab & MTEncode(choices(i))
        Next
        response = MTRpc("read", fields)
        pos = InStr(response, vbTab)
        MatchIndex = CInt(Left(response, pos - 1))
        value = Mid(response, pos + 1)
        If MatchIndex > 0 Then
            Session.Record value & choices(LBound(choices) + MatchIndex - 1)
        Else
            Session.Record value
        End If
        ReadWithTimeout = value
    End Function

    Public Sub Clear()
        Call MTRpc("clear", "")
    End Sub

    Public Property Get CurrentRow()
        CurrentRow = CInt(MTRpc("row", ""))
    End Property

    Public Property Get Columns()
        Columns = CInt(MTRpc("columns", ""))
    End Property

    Public Property Get Rows()
        Rows = CInt(MTRpc("rows", ""))
    End Property

    Public Function MTGet(topRow, leftCol, bottomRow, rightCol)
        MTGet = MTRpc("screen", Join(Array(topRow, leftCol, bottomRow, rightCol), vbTab))
    End Function
End Class

Class MTCrt
    Public Screen, Session, ScriptFullName
    Private Sub Class_Initialize()
        Set Session = New MTSession
        Set Screen = New MTScreen
        Set Screen.Session = Session
        ScriptFullName = WScript.Arguments(0)
    End Sub

    Public Sub Sleep(milliseconds)
        WScript.Sleep milliseconds
    End Sub
End Class

Function MTSource(path, encoding)
    Dim fso, reader, source, stream
    If encoding = "utf-8" Then
        Set stream = CreateObject("ADODB.Stream")
        stream.Type = 2
        stream.Charset = "utf-8"
        stream.Open
        stream.LoadFromFile path
        source = stream.ReadText
        stream.Close
    Else
        Set fso = CreateObject("Scripting.FileSystemObject")
        If encoding = "utf-16le" Then
            Set reader = fso.OpenTextFile(path, 1, False, -1)
        Else
            Set reader = fso.OpenTextFile(path, 1)
        End If
        source = reader.ReadAll
        reader.Close
    End If
    MTSource = source
End Function

Function MTArgumentEnd(source, start, parenthesized)
    Dim i, ch, depth, quoted, lineStart
    depth = 0
    lineStart = start
    For i = start To Len(source)
        ch = Mid(source, i, 1)
        If ch = """" Then
            quoted = Not quoted
        ElseIf Not quoted Then
            Select Case ch
                Case "("
                    depth = depth + 1
                Case ")"
                    If parenthesized And depth = 0 Then Exit For
                    depth = depth - 1
                Case "'", ":"
                    If Not parenthesized And depth = 0 Then Exit For
                Case vbCr, vbLf
                    If Not parenthesized And depth = 0 Then
                        If Right(RTrim(Replace(Mid(source, lineStart, i - lineStart), vbTab, " ")), 1) <> "_" Then Exit For
                    End If
                    If ch = vbCr And Mid(source, i + 1, 1) = vbLf Then i = i + 1
                    lineStart = i + 1
            End Select
        End If
    Next
    MTArgumentEnd = i
End Function

Function MTScreenCalls(source)
    Dim pattern, match, result, cursor, from, after, finish, method, bracketed, arguments, trailing
    Set pattern = New RegExp
    pattern.Global = True
    pattern.IgnoreCase = True
    pattern.Pattern = """(?:""""|[^""\r\n])*""|'[^\r\n]*|\bRem[ \t]+[^\r\n]*|\bcrt[ \t]*\.[ \t]*Screen[ \t]*\.[ \t]*(Get|ReadString|WaitForStrings?)\b"
    cursor = 1
    For Each match In pattern.Execute(source)
        from = match.FirstIndex + 1
        If from >= cursor And Len(match.SubMatches(0)) > 0 Then
            method = match.SubMatches(0)
            after = from + match.Length
            result = result & Mid(source, cursor, from - cursor)
            If LCase(method) = "get" Then
                result = result & "crt.Screen.MTGet"
                cursor = after
            Else
                Do While Mid(source, after, 1) = " " Or Mid(source, after, 1) = vbTab
                    after = after + 1
                Loop
                bracketed = Mid(source, after, 1) = "("
                result = result & "crt.Screen." & method
                If bracketed Then
                    after = after + 1
                    result = result & "("
                Else
                    result = result & " "
                End If
                finish = MTArgumentEnd(source, after, bracketed)
                arguments = Mid(source, after, finish - after)
                trailing = RTrim(Replace(arguments, vbTab, " "))
                If Len(trailing) > 0 Then
                    ' Place the closing parenthesis before spaces leading into an inline comment.
                    result = result & "Array(" & MTScreenCalls(Left(arguments, Len(trailing))) & ")" & Mid(arguments, Len(trailing) + 1)
                Else
                    result = result & "Array()"
                End If
                cursor = finish
            End If
        End If
    Next
    MTScreenCalls = result & Mid(source, cursor)
End Function

Sub MTRun(source)
    On Error Resume Next
    ExecuteGlobal source
    If Err.Number <> 0 Then
        WScript.StdOut.WriteLine "MT" & vbTab & "error" & vbTab & MTEncode("0x" & Hex(Err.Number) & " " & Err.Description)
        WScript.Quit 1
    End If
    On Error GoTo 0
End Sub

Dim crt, MTCode, MTPattern
Set crt = New MTCrt
MTCode = MTSource(crt.ScriptFullName, WScript.Arguments(1))
Set MTPattern = New RegExp
MTPattern.Global = True
MTPattern.IgnoreCase = True
MTPattern.Multiline = True
MTPattern.Pattern = "^[ \t]*(#\s*\$[^\r\n]*|Option Explicit[ \t]*)"
MTCode = MTPattern.Replace(MTCode, "")
MTCode = MTScreenCalls(MTCode)
MTPattern.Pattern = "^[ \t]*(Call[ \t]+)?Main([ \t]*\([ \t]*\))?[ \t]*\r?$"
If Not MTPattern.Test(MTCode) Then
    MTPattern.Pattern = "^[ \t]*(Public[ \t]+|Private[ \t]+)?Sub[ \t]+Main\b"
    If MTPattern.Test(MTCode) Then MTCode = MTCode & vbCrLf & "Main"
End If
MTRun MTCode
WScript.StdOut.WriteLine "MT" & vbTab & "done"
