---
title: 'Rust基本语法学习笔记'
description: '记录一下学习Rust过程中的一些重点'
pubDate: "2026-12-29T15:02:00+08:00"
heroImage: "./my8d4cwb24ft-arber-xhabija-fTTscfYW6Dk-unsplash.jpg"
tags: ["Rust", "笔记"]
---

# Rust基本语法学习笔记

## 1.绪言

在某天沉浸于vibe coding的快感中，突然惊醒过来，意识到当我已经借助Agent搭建起了代码总量7-8w行，如果算上两个外部子进程依赖项目就有10w+行的项目时，我却对于这个桌面端软件项目的核心语言——Rust几乎一无所知

于是反省自己，认为应当投入一些时间，至少去了解Rust的一些基本语法，同时在这个过程中提升对项目的掌控力，知识点顺序较为杂乱，因为我是沿着项目看到哪里不懂就写哪里

长期维护（可能吧

---

## 2.变量遮蔽

参考文献：

```rust
let builder = tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_clipboard_manager::init());

#[cfg(not(debug_assertions))]
let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
```

其中`builder`是个应用构建器，然后`plugin()`方法的作用是向这个构建器插入一些插件，这些插件为应用提供一些能力，比如`opener`提供打开文件或URL的能力，`clipboard`提供读取剪贴板的能力

重点看下面，我们看到这里在生产构建中为构建器插入`updater`这个更新器，但是它用的是`let builder = builder.plugin(...)`

那么为什么要这么做？为什么不直接

```rust
builder = builder.plugin(...);
```

或者干脆

```rust
builder.plugin(...);
```

这就涉及到Rust本身的变量声明规则，对于Rust，声明一个变量使用`let`关键字，而且默认不可变，需要加上`mut`关键字才可变：

```rust
let x = 5;
x = 6;  // 报错

let mut y = 5;
y = 6;  // 正常
```

而**变量遮蔽**指的是，用`let`关键字声明一个与已有变量同名的新变量，然后新变量会遮住旧变量，注意是遮住，也就是说，旧变量此时仍然存在

比如

```rust
let x = 5;
let x = x + 1;
// x = 6
```

现在我们调用`x`，拿到的就是新值，但是旧的那个`x = 5`还在，只是暂时无法通过原名访问，直到遮住它的新变量离开作用域

我们为什么要用变量遮蔽呢？原因就是前面提到的Rust声明变量时的默认不变性，如果我们使用那两种方法来修改`builder`，编译器就会认为我们修改了`builder`本身，从而报错

Rust采用默认不变性，本质上和它的特性与设计哲学息息相关，Rust所秉持的宗旨就是将痛苦留到编译期，将轻松与可靠性留给运行期

当变量默认可变时，编译器就无法区分这个是你故意修改，还是你改了不该改的东西，而默认不可变迫使你主动声明意图，如果需要可变，加上`mut`

---

## 3.`match`：模式匹配

参考文献：

```rust
let (note, body) = match input.kind {
    CaptureKind::Note if input.body.is_none() => (None, input.note),
    _ => (input.note, input.body),
};
```

简单来说`match`就是其他语言像cpp的`switch`，但是功能要强大得多

对于最基本的语法，有

```rust
match value {
    pattern1 => expression1,
    pattern2 => expression2,
    _ => default_expression,    // 通配符，匹配所有的剩余情况
}
```

每个分支返回一个值，每个分支的返回值必须一致

然后是字面量匹配，本质是一些语法糖：

```rust
match x {
    0 => println!("zero"),
    1 | 2 => println!("one or two"),    // 用 | 匹配多个模式
    3..=5 => println!("three to five"),     // 范围模式
    _ => println!("other"),
}
```

接着是最经典的应用：解构枚举

```rust
match some_option {
    Some(value) => println!("got {}", value),
    None => println!("gunmu"),
}
```

或者

```rust
match result {
    Ok(v) => println!("success: {}", v),
    Err(e) => println!("error: {}", e),
}
```

在具体讲这个解构枚举之前，我们需要先了解Rust中的枚举以及两个经典的枚举类型：`Option`和`Result`

首先Rust的枚举，和cpp的枚举有一些类似，但并不完全相同，最核心的区别在于Rust的枚举是完全封闭的类型构造，并且可以携带值，而cpp反之

对于完全封闭，意思是Rust的枚举声明的是一个有效值集合，任何不在声明列表中的判别值都是非法的，例如若有枚举

```rust
enum Color {
    Red,
    Yellow,
    Blue,
}
```

那么`Color`类型只可能有这三个值，而cpp则不是，一个cpp枚举可以持有其底层整型所能表示的任何值，即使这些值从未在枚举声明中给出，例如`static_cast<Color>(114514)`在cpp中是完全合法的`Color`类型

同时Rust的枚举可以携带数据，形式包括元组变体或者结构体变体

例如

```rust
enum Event {
    Click(i32, i32),
    Type(String),
    Move{ x: i32, y: i32},
}
```

OK这就是Rust枚举的大致介绍，接下来我们来看`Option`和`Result`，这两个是标准库中最重要的枚举类型，分别处理了“有没有值”以及“有没有成功”的问题

```rust
enum Option<T> {
    Some(T),
    None,
}
```

以及

```rust
enum Result<v, e> {
    Ok(v),
    Err(e),
}
```

为什么要设计这两个东西出来？这也是Rust的设计哲学的一部分，它通过类型系统来强制调用者处理所有情况，你必须在写代码的时候就预先想好这里有值怎么样，没有值怎么样，正常怎么样，出现错误怎么样

回到解构枚举，我们前面说Rust的枚举是可以携带数据的，这就是所谓“解构”的由来，像是上面关于`Result`的`match`实现解构枚举的例子，输入值是`Result`枚举类型，其中的`Ok(v)`携带了一个值`v`，我们就可以通过`Ok(v) => println!("value:{}", v)`的方式把这个`v`拿出来进行处理，这就是解构枚举
